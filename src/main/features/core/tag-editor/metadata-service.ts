import type { ArtworkKind, ArtworkOp, BatchFileError, TagValue } from '/@/shared/types/tag-editor';

import { constants, promises as fsPromises } from 'fs';
import {
    type IAudioMetadata,
    type ICommonTagsResult,
    MediaFile,
    parseFile,
    selectCover,
    type TagPatch,
    UnsupportedFeatureError,
    updateFile,
} from 'music-metadata/node';

import log from '/@/main/logger';
import { TAG_PROPERTIES } from '/@/shared/constants/tag-properties';
import { getImageMimeTypeFromPath } from '/@/shared/utils/image-mime';

const BATCH_CONCURRENCY = 8;

type CommonField = keyof ICommonTagsResult;

/**
 * Editor keys which music-metadata reads and writes as a common field, whatever the tag format.
 * Any other key is a custom tag, stored in a user-defined field of the format.
 */
const COMMON_FIELDS: Record<string, CommonField> = {
    acoustidFingerprint: 'acoustIdFingerprint',
    acoustidId: 'acoustId',
    album: 'album',
    albumArtist: 'albumArtist',
    ALBUMARTISTS: 'albumArtists',
    albumArtistSort: 'albumArtistSort',
    albumSort: 'albumSort',
    ARRANGER: 'arrangers',
    artist: 'artist',
    ARTISTS: 'artists',
    artistSort: 'artistSort',
    asin: 'asin',
    barcode: 'barcode',
    bpm: 'bpm',
    catalogNumber: 'catalogNumber',
    comment: 'comments',
    compilation: 'compilation',
    composer: 'composers',
    composerSort: 'composerSort',
    conductor: 'conductors',
    copyright: 'copyright',
    date: 'date',
    discNumber: 'discNumber',
    DISCSUBTITLE: 'discSubtitle',
    DJMIXER: 'djMixers',
    encodedBy: 'encodedBy',
    encoding: 'encoderSettings',
    ENGINEER: 'engineers',
    genre: 'genres',
    grouping: 'grouping',
    INITIALKEY: 'key',
    isrc: 'isrcs',
    label: 'labels',
    language: 'language',
    LICENSE: 'license',
    lyricist: 'lyricists',
    lyrics: 'lyrics',
    media: 'media',
    MIXER: 'mixers',
    mood: 'mood',
    MOVEMENTNAME: 'movement',
    musicbrainzArtistId: 'mbArtistId',
    musicbrainzReleaseArtistId: 'mbAlbumArtistId',
    musicbrainzReleaseGroupId: 'mbReleaseGroupId',
    musicbrainzReleaseId: 'mbReleaseId',
    musicbrainzReleaseTrackId: 'mbReleaseTrackId',
    musicbrainzTrackId: 'mbRecordingId',
    musicbrainzWorkId: 'mbWorkId',
    originalAlbum: 'originalAlbum',
    originalArtist: 'originalArtist',
    originalDate: 'originalDate',
    ORIGINALYEAR: 'originalYear',
    podcastId: 'podcastId',
    podcastUrl: 'podcastUrl',
    producer: 'producers',
    publisher: 'publishers',
    releaseCountry: 'releaseCountry',
    RELEASEDATE: 'releaseDate',
    releaseStatus: 'releaseStatus',
    releaseType: 'releaseType',
    remixedBy: 'remixers',
    replayGainAlbumGain: 'replayGainAlbumGain',
    replayGainAlbumPeak: 'replayGainAlbumPeak',
    replayGainTrackGain: 'replayGainTrackGain',
    replayGainTrackPeak: 'replayGainTrackPeak',
    script: 'script',
    subtitle: 'subtitles',
    title: 'title',
    titleSort: 'titleSort',
    totalDiscs: 'discTotal',
    totalTracks: 'trackTotal',
    trackNumber: 'trackNumber',
    WEBSITE: 'website',
    work: 'work',
    WRITER: 'writers',
};

type Comment = { descriptor?: string; text?: string };
type Ratio = { dB: number; ratio: number };
const gain = ({ dB }: Ratio) => `${dB.toFixed(2)} dB`;
const peak = ({ ratio }: Ratio) => ratio.toFixed(6);
/** The comment of a file is the one without a descriptor; iTunes keeps its normalization data in the others. */
const isPlainComment = ({ descriptor }: Comment) => !descriptor;

/** Common fields whose value is not plain text: how to show them in the editor. */
const READ: Partial<Record<CommonField, (value: never) => unknown>> = {
    comments: (comments: Comment[]) => comments.filter(isPlainComment).map(({ text }) => text),
    compilation: (flag: boolean) => (flag ? '1' : '0'),
    lyrics: (lyrics: { text?: string }[]) => lyrics.map(({ text }) => text),
    replayGainAlbumGain: gain,
    replayGainAlbumPeak: peak,
    replayGainTrackGain: gain,
    replayGainTrackPeak: peak,
};

const toNumber = (value: TagValue): number => {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(`Not a number: ${value}`);
    return number;
};

/** Common fields whose value is not plain text: how to store what the editor holds. */
const WRITE: Partial<Record<CommonField, (value: TagValue, common: ICommonTagsResult) => unknown>> =
    {
        comments: (value, { comments = [] }) => [
            ...comments.filter((comment) => !isPlainComment(comment)),
            ...[value].flat().map((text) => ({ text })),
        ],
        compilation: (value) => value === '1',
        discNumber: toNumber,
        discTotal: toNumber,
        lyrics: (value) => [value].flat().join('\n\n'),
        originalYear: toNumber,
        trackNumber: toNumber,
        trackTotal: toNumber,
    };

interface TagFormat {
    /** Matches the container name music-metadata reports */
    container: RegExp;
    /** Prefix of the native id of a user-defined text field */
    prefix: string;
    /** Native ids which are not user-defined fields */
    skip?: RegExp;
    /** Native tag type written to this container, or what its name starts with */
    tagType: string;
}

/**
 * Vorbis comments are name/value pairs, which the editor shows and edits as they are.
 * The other formats are read and written through the common fields of music-metadata,
 * and hold the custom tags in their user-defined text fields.
 */
const VORBIS: TagFormat = { container: /^(flac|ogg)/i, prefix: '', tagType: 'vorbis' };

const TAG_FORMATS: TagFormat[] = [
    VORBIS,
    {
        container: /^(monkey|musepack|wavpack)/i,
        prefix: '',
        skip: /^(disc|track|year)$/i,
        tagType: 'APEv2',
    },
    {
        container: /^asf/i,
        prefix: '',
        skip: /^WM\/|^(Author|Copyright|Description|Rating|Title)$/,
        tagType: 'asf',
    },
    { container: /^(adts|mpeg|wave)|^$/i, prefix: 'TXXX:', tagType: 'ID3v2' },
    { container: /./, prefix: '----:com.apple.iTunes:', tagType: 'iTunes' },
];

const getTagFormat = ({ format }: IAudioMetadata) =>
    TAG_FORMATS.find(({ container }) => container.test(format.container ?? '')) as TagFormat;

const comparable = (name: string) => name.replace(/[^a-z0-9]/gi, '').toUpperCase();

/** Editor key by field name, ignoring case and punctuation: `MusicBrainz Album Id` is `MUSICBRAINZ_ALBUMID`. */
const KEY_BY_NAME = new Map<string, string>([
    ...Object.entries(TAG_PROPERTIES).map(([key, name]) => [comparable(name), key] as const),
    // Field names taggers use next to the ones above
    ['MUSICBRAINZALBUMRELEASECOUNTRY', 'releaseCountry'],
    ['MUSICBRAINZALBUMSTATUS', 'releaseStatus'],
    ['MUSICBRAINZALBUMTYPE', 'releaseType'],
    ['ORGANIZATION', 'label'],
    ['TOTALDISCS', 'totalDiscs'],
    ['TOTALTRACKS', 'totalTracks'],
]);

const toKey = (name: string) => KEY_BY_NAME.get(comparable(name)) ?? name.toUpperCase();

interface NativeTag {
    /** Native id to write the tag with */
    id: string;
    key: string;
    value: string;
}

/** The text fields the editor addresses by native id: Vorbis comments, or the user-defined fields no common field covers. */
const readNativeTags = (metadata: IAudioMetadata, tagFormat: TagFormat): NativeTag[] => {
    const tags: NativeTag[] = [];
    for (const [tagType, nativeTags] of Object.entries(metadata.native)) {
        if (!tagType.startsWith(tagFormat.tagType)) continue;
        for (const tag of nativeTags) {
            const { value } = tag as { id: string; value: unknown };
            if (typeof value !== 'string') continue;
            // ID3v2.2 names its user-defined text field `TXX:description`
            const id = tag.id.startsWith('TXX:') ? `TXXX${tag.id.slice(3)}` : tag.id;
            if (!id.startsWith(tagFormat.prefix) || tagFormat.skip?.test(id)) continue;
            const key = toKey(id.slice(tagFormat.prefix.length));
            if (tagFormat === VORBIS || !(key in COMMON_FIELDS)) {
                tags.push({ id, key, value: value as string });
            }
        }
    }
    return tags;
};

/** The tags of a file as the editor shows them: values by editor key. */
const readTags = (metadata: IAudioMetadata): Record<string, TagValue> => {
    const tagFormat = getTagFormat(metadata);
    const values: Record<string, string[]> = {};
    const add = (key: string, value: unknown) => {
        for (const item of [value].flat()) {
            if (item !== undefined && item !== null && item !== '') {
                (values[key] ??= []).push(String(item));
            }
        }
    };

    if (tagFormat !== VORBIS) {
        // Older tags hold a year only
        const common = { date: metadata.common.year, ...metadata.common };
        for (const [key, field] of Object.entries(COMMON_FIELDS)) {
            const value = common[field];
            if (value !== undefined && value !== null) {
                add(key, READ[field] ? READ[field](value as never) : value);
            }
        }
    }
    // The same value under two names of one field (`TRACKTOTAL`, `TOTALTRACKS`) is shown once
    const names = new Map<string, string>();
    for (const { id, key, value } of readNativeTags(metadata, tagFormat)) {
        const name = names.get(`${key}=${value}`) ?? id;
        names.set(`${key}=${value}`, name);
        if (name === id) add(key, value);
    }
    if (values.lyrics) values.lyrics = [values.lyrics.join('\n\n')];

    return Object.fromEntries(
        Object.entries(values).map(([key, items]) => [key, items.length === 1 ? items[0] : items]),
    );
};

/** Returns an error entry for each path that is missing or not writable by the current process. */
export async function checkPathsWritable(paths: string[]): Promise<BatchFileError[]> {
    const failed: BatchFileError[] = [];
    await Promise.all(
        paths.map(async (filePath) => {
            try {
                await fsPromises.access(filePath, constants.F_OK | constants.W_OK);
            } catch (err) {
                failed.push({
                    code: (err as NodeJS.ErrnoException).code,
                    error: err instanceof Error ? err.message : String(err),
                    path: filePath,
                });
            }
        }),
    );
    return failed;
}

/** Reads an image file and returns it as base64 + MIME type for IPC transport to the renderer. */
export async function readLocalImageFile(filePath: string) {
    const buf = await fsPromises.readFile(filePath);
    return {
        data: buf.toString('base64'),
        mimeType: getImageMimeTypeFromPath(filePath),
    };
}

const tagValuesEqual = (a: TagValue, b: TagValue | undefined): boolean => {
    if (Array.isArray(a) || Array.isArray(b)) {
        return (
            Array.isArray(a) &&
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((value, index) => value === b[index])
        );
    }
    return a === b;
};

/** Runs `fn` over `items` with at most `concurrency` tasks in flight at once. Stops early if `signal` is aborted. */
const mapWithConcurrency = async <T>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<void>,
    signal?: AbortSignal,
): Promise<void> => {
    let nextIndex = 0;
    const worker = async () => {
        while (nextIndex < items.length) {
            if (signal?.aborted) return;
            const index = nextIndex;
            nextIndex += 1;
            await fn(items[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
};

/**
 * Reads all tags and artwork from a batch of audio files via music-metadata.
 * Returns the tags the editor addresses by name, plus the custom tags present on disk.
 * Values that differ across files are merged to `null` and shown as "(Multiple Values)" in the editor.
 * Artwork bytes are captured from the first successful file; subsequent files only contribute their size for comparison.
 */
export async function readFilesMetadataBatch(
    filePaths: string[],
    onProgress?: (processed: number, total: number) => void,
    signal?: AbortSignal,
): Promise<{
    artworkData?: string;
    artworkKind: ArtworkKind;
    artworkMimeType?: string;
    failedFiles: BatchFileError[];
    fileArtwork: Record<string, { data: string; mimeType: string }>;
    fileTags: Record<string, Record<string, TagValue>>;
    multiValueKeys: string[];
    readCount: number;
    success: boolean;
    tagSummary: Record<string, null | TagValue>;
    totalCount: number;
}> {
    const totalCount = filePaths.length;
    const failedFiles: BatchFileError[] = [];
    const multiValueKeys = new Set<string>();
    const tagSummary: Record<string, null | TagValue> = {};
    const fileTags: Record<string, Record<string, TagValue>> = {};
    const fileArtwork: Record<string, { data: string; mimeType: string }> = {};
    let artworkKind = 'none' as ArtworkKind;
    let artworkByteSize: number | undefined;
    let artworkData: string | undefined;
    let artworkMimeType: string | undefined;
    let readCount = 0;
    let processed = 0;

    await mapWithConcurrency(
        filePaths,
        BATCH_CONCURRENCY,
        async (filePath) => {
            try {
                const metadata = await parseFile(filePath, { duration: false });
                const normalized = readTags(metadata);
                fileTags[filePath] = normalized;
                for (const [key, value] of Object.entries(normalized)) {
                    if (Array.isArray(value)) multiValueKeys.add(key);
                }
                const frontCover = selectCover(metadata.common.picture);
                const hasCoverArt = frontCover !== null;
                const picSize = frontCover?.data.length;

                if (frontCover) {
                    fileArtwork[filePath] = {
                        data: Buffer.from(frontCover.data).toString('base64'),
                        mimeType: frontCover.format,
                    };
                }

                if (readCount === 0) {
                    Object.assign(tagSummary, normalized);
                    artworkKind = hasCoverArt ? 'common' : 'none';
                    artworkByteSize = picSize;
                    if (frontCover) {
                        artworkData = fileArtwork[filePath].data;
                        artworkMimeType = frontCover.format;
                    }
                } else {
                    for (const k of Object.keys(tagSummary)) {
                        if (tagSummary[k] !== null && !tagValuesEqual(tagSummary[k], normalized[k]))
                            tagSummary[k] = null;
                    }
                    for (const k of Object.keys(normalized)) {
                        if (!(k in tagSummary)) tagSummary[k] = null;
                    }
                    if (artworkKind !== 'mixed') {
                        if (
                            hasCoverArt !== (artworkKind === 'common') ||
                            picSize !== artworkByteSize
                        ) {
                            artworkKind = 'mixed';
                        }
                    }
                }

                readCount += 1;
            } catch (err) {
                failedFiles.push({
                    code: (err as NodeJS.ErrnoException).code,
                    error: err instanceof Error ? err.message : String(err),
                    path: filePath,
                });
            }
            processed += 1;
            onProgress?.(processed, totalCount);
        },
        signal,
    );

    return {
        artworkKind,
        failedFiles,
        fileArtwork,
        fileTags,
        multiValueKeys: [...multiValueKeys],
        readCount,
        success: readCount > 0,
        tagSummary,
        totalCount,
        ...(artworkData ? { artworkData, artworkMimeType } : {}),
    };
}

/** The edits as a music-metadata patch for this file: `null` removes a field, an absent one is kept. */
const toPatch = (
    metadata: IAudioMetadata,
    edits: Record<string, TagValue>,
    removed: string[],
    artworkOp?: ArtworkOp,
): TagPatch => {
    const fields: Record<string, unknown> = {};
    const native: Record<string, null | TagValue> = {};
    const changes: [string, null | TagValue][] = [
        ...Object.entries(edits),
        ...removed.map((key): [string, null] => [key, null]),
    ];

    const tagFormat = getTagFormat(metadata);
    const nativeTags = readNativeTags(metadata, tagFormat);

    for (const [key, value] of changes) {
        const field = COMMON_FIELDS[key];
        if (field && tagFormat !== VORBIS) {
            fields[field] =
                value === null ? null : (WRITE[field]?.(value, metadata.common) ?? value);
            continue;
        }
        // One field can be present under several names: the edit replaces them all
        for (const tag of nativeTags) if (tag.key === key) native[tag.id] = null;
        if (value !== null) native[tagFormat.prefix + (TAG_PROPERTIES[key] ?? key)] = value;
    }

    if (artworkOp) {
        fields.picture =
            artworkOp.type === 'clear'
                ? null
                : [{ data: artworkOp.bytes, format: artworkOp.mimeType, type: 'Cover (front)' }];
    }

    return { ...fields, ...(Object.keys(native).length > 0 ? { native } : {}) };
};

/**
 * music-metadata writes ID3v2.4, and updates such a tag in place.
 * An ID3v2.2 or ID3v2.3 tag, one with a header it does not update, or an ID3v1 tag,
 * is replaced by a single new ID3v2.4 tag, which carries over what music-metadata read from the file.
 */
const replaceId3Tag = async (filePath: string, patch: TagPatch) => {
    const file = await MediaFile.open(filePath);
    Object.assign(file.metadata.common, patch);
    await file.save({ replaceId3: true });
};

/**
 * music-metadata updates the Vorbis comments of a FLAC file and leaves a trailing ID3v1 tag as it is.
 * Remove that one, so it does not bring back a field which was removed.
 */
const removeId3v1Tag = async (filePath: string) => {
    const file = await fsPromises.open(filePath, 'r+');
    try {
        const { size } = await file.stat();
        const { buffer } = await file.read(Buffer.alloc(3), 0, 3, size - 128);
        if (buffer.toString('latin1') === 'TAG') await file.truncate(size - 128);
    } finally {
        await file.close();
    }
};

const writeTags = async (
    filePath: string,
    edits: Record<string, TagValue>,
    removed: string[],
    artworkOp?: ArtworkOp,
) => {
    const metadata = await parseFile(filePath, { duration: false, skipCovers: true });
    const patch = toPatch(metadata, edits, removed, artworkOp);
    const tagTypes: string[] = metadata.format.tagTypes ?? [];
    const hasId3 = (...versions: string[]) =>
        getTagFormat(metadata).tagType === 'ID3v2' &&
        versions.some((version) => tagTypes.includes(`ID3${version}`));

    if (hasId3('v2.2', 'v2.3', 'v1')) {
        await replaceId3Tag(filePath, patch);
        return;
    }

    try {
        // A FLAC file is tagged with Vorbis comments: an ID3 tag in front of it would keep the old values
        await updateFile(filePath, patch, { stripFlacId3: metadata.format.container === 'FLAC' });
    } catch (err) {
        if (!(err instanceof UnsupportedFeatureError) || !hasId3('v2.4')) throw err;
        log.info('Replacing an ID3v2.4 tag which cannot be updated in place', { filePath });
        await replaceId3Tag(filePath, patch);
        return;
    }
    if (tagTypes.includes('ID3v1')) await removeId3v1Tag(filePath);
};

/**
 * Writes tag edits and/or artwork to a batch of audio files via music-metadata.
 * Only the fields present in `edits`/`removed` are touched — all other existing tags are preserved.
 * Array values are written as true multivalue fields; scalar values remain single-valued.
 * Each file is replaced atomically: the audio is copied as it is, next to the new tags.
 */
export async function writeFilesTags(
    filePaths: string[],
    edits: Record<string, TagValue>,
    removed: string[],
    artworkOp?: ArtworkOp,
    onProgress?: (processed: number, total: number) => void,
): Promise<{ failedFiles: BatchFileError[]; success: boolean }> {
    const notWritable = await checkPathsWritable(filePaths);
    const notWritableSet = new Set(notWritable.map((f) => f.path));

    const writablePaths = filePaths.filter((p) => !notWritableSet.has(p));
    const failedFiles: BatchFileError[] = [...notWritable];

    if (writablePaths.length === 0) {
        return { failedFiles, success: false };
    }

    const hasEdits = Object.keys(edits).length > 0 || removed.length > 0;

    if (!hasEdits && !artworkOp) {
        return { failedFiles, success: failedFiles.length === 0 };
    }

    let processed = 0;
    const total = writablePaths.length;

    await mapWithConcurrency(writablePaths, BATCH_CONCURRENCY, async (path) => {
        try {
            await writeTags(path, edits, removed, artworkOp);
        } catch (err) {
            failedFiles.push({ error: String(err), path });
        }
        processed += 1;
        onProgress?.(processed, total);
    });

    return { failedFiles, success: failedFiles.length === 0 };
}
