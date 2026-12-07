import { TAG_PROPERTIES } from '/@/shared/constants/tag-properties';

/** Tags pinned to the top of the editor table (most frequently edited). */
export const FIELD_PRIORITY: readonly string[] = [
    'title',
    'artist',
    'album',
    'albumArtist',
    'trackNumber',
    'discNumber',
    'date',
];

export interface KnownTag {
    key: string;
    tagName: string;
    type: TagFieldType;
}

/** Which form control to render for a tag row. */
export type TagFieldType = 'boolean' | 'number' | 'string' | 'textarea';

/**
 * Per-key type overrides and extras. Keys absent from TAG_PROPERTIES are appended as
 * extra entries.
 */
const TAG_CONFIG: Record<string, { type?: TagFieldType }> = {
    acoustidFingerprint: { type: 'textarea' },
    // extras not in TAG_PROPERTIES (common MusicBrainz Picard tags)
    ARTISTS: {},
    artistSort: {},
    bpm: { type: 'number' },
    catalogNumber: {},
    comment: { type: 'textarea' },
    compilation: { type: 'boolean' },
    composerSort: {},
    discNumber: {},
    lyrics: { type: 'textarea' },
    musicbrainzArtistId: {},
    musicbrainzReleaseArtistId: {},
    musicbrainzReleaseGroupId: {},
    musicbrainzReleaseId: {},
    musicbrainzReleaseTrackId: {},
    musicbrainzTrackId: {},
    musicbrainzWorkId: {},
    originalAlbum: {},
    originalArtist: {},
    originalDate: {},
    ORIGINALYEAR: { type: 'number' },
    RELEASECOUNTRY: { type: 'string' },
    RELEASESTATUS: { type: 'string' },
    RELEASETYPE: { type: 'string' },
    remixedBy: {},
    titleSort: {},
    totalDiscs: {},
    totalTracks: {},
    trackNumber: {},
};

/** Field definitions derived from TAG_PROPERTIES plus any extras in TAG_CONFIG. */
export const KNOWN_TAGS: KnownTag[] = [
    ...Object.entries(TAG_PROPERTIES).map(([key, tagName]) => ({
        key,
        tagName,
        type: TAG_CONFIG[key]?.type ?? ('string' as TagFieldType),
    })),
    ...Object.entries(TAG_CONFIG)
        .filter(([key]) => !(key in TAG_PROPERTIES))
        .map(([key, cfg]) => ({
            key,
            tagName: key,
            type: cfg.type ?? ('string' as TagFieldType),
        })),
];

export const KNOWN_TAG_MAP = new Map(KNOWN_TAGS.map((t) => [t.key, t]));

/**
 * Resolves a raw tag name to its editor key. Known tags return their
 * canonical key; unknown names are uppercased, the form custom tags are addressed by.
 */
export const resolveTagKey = (input: string): string => {
    const trimmed = input.trim();
    if (!trimmed) return trimmed;

    const exact = KNOWN_TAGS.find((tag) => tag.tagName === trimmed || tag.key === trimmed);
    if (exact) return exact.key;

    const lower = trimmed.toLowerCase();
    const insensitive = KNOWN_TAGS.find(
        (tag) => tag.tagName.toLowerCase() === lower || tag.key.toLowerCase() === lower,
    );
    if (insensitive) return insensitive.key;

    return trimmed.toUpperCase();
};
