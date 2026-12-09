import { app, net } from 'electron';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';

import log from '/@/main/logger';
import { ArtistImageSource } from '/@/shared/types/domain-types';

export const USER_AGENT = 'Feishin/1.0 (https://github.com/jeffvli/feishin)';
export const LASTFM_PLACEHOLDER_ID = '2a96cbd8b46e442fc41c2b86b821562f';

interface CachedUrlEntry {
    expiresAt: number;
    url: null | string;
}

type CacheNamespace = 'album' | 'artist';

interface PersistedImageCacheData {
    album?: Record<string, CachedUrlEntry>;
    artist?: Record<string, CachedUrlEntry>;
}

const POSITIVE_DISK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NEGATIVE_MEMORY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_PERSISTENT_CACHE_ENTRIES = 2000;
const DISK_FLUSH_DELAY_MS = 1500;
const CACHE_FILE_NAME = 'online-image-cache.json';

const memoryCaches: Record<CacheNamespace, Map<string, CachedUrlEntry>> = {
    album: new Map(),
    artist: new Map(),
};

let diskLoaded = false;
let diskDirty = false;
let quitHookRegistered = false;
let flushTimer: null | ReturnType<typeof setTimeout> = null;

const getCacheFilePath = () => path.join(app.getPath('userData'), CACHE_FILE_NAME);

const serializeCaches = (): PersistedImageCacheData => {
    const now = Date.now();
    const serializeMap = (map: Map<string, CachedUrlEntry>) => {
        const record: Record<string, CachedUrlEntry> = {};
        for (const [key, entry] of map.entries()) {
            if (entry.url && now < entry.expiresAt) {
                record[key] = entry;
            }
        }
        return record;
    };

    return {
        album: serializeMap(memoryCaches.album),
        artist: serializeMap(memoryCaches.artist),
    };
};

const flushDiskCacheSync = () => {
    if (!diskDirty) {
        return;
    }

    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }

    diskDirty = false;
    try {
        fs.mkdirSync(path.dirname(getCacheFilePath()), { recursive: true });
        fs.writeFileSync(getCacheFilePath(), JSON.stringify(serializeCaches()), 'utf8');
    } catch (error) {
        log.warn('Failed to flush online image cache', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
};

const scheduleDiskFlush = () => {
    diskDirty = true;

    if (!quitHookRegistered) {
        quitHookRegistered = true;
        app.once('will-quit', flushDiskCacheSync);
    }

    if (flushTimer) {
        return;
    }

    flushTimer = setTimeout(() => {
        flushTimer = null;
        if (!diskDirty) {
            return;
        }
        diskDirty = false;
        void fsPromises
            .mkdir(path.dirname(getCacheFilePath()), { recursive: true })
            .then(() =>
                fsPromises.writeFile(getCacheFilePath(), JSON.stringify(serializeCaches()), 'utf8'),
            )
            .catch((error) => {
                log.warn('Failed to write online image cache', {
                    error: error instanceof Error ? error.message : String(error),
                });
            });
    }, DISK_FLUSH_DELAY_MS);
    flushTimer.unref?.();
};

const ensureDiskLoaded = () => {
    if (diskLoaded) {
        return;
    }

    diskLoaded = true;
    const now = Date.now();

    try {
        const raw = fs.readFileSync(getCacheFilePath(), 'utf8');
        const parsed = JSON.parse(raw) as PersistedImageCacheData;

        for (const namespace of ['artist', 'album'] as const) {
            const entries = parsed[namespace];
            if (!entries || typeof entries !== 'object') {
                continue;
            }
            const map = memoryCaches[namespace];
            for (const [key, entry] of Object.entries(entries)) {
                if (
                    entry &&
                    typeof entry.url === 'string' &&
                    typeof entry.expiresAt === 'number' &&
                    now < entry.expiresAt &&
                    map.size < MAX_PERSISTENT_CACHE_ENTRIES
                ) {
                    map.set(key, entry);
                }
            }
        }
    } catch {
        // Cache file does not exist yet or is malformed
    }
};

const pruneNamespace = (map: Map<string, CachedUrlEntry>, now: number) => {
    for (const [key, entry] of map.entries()) {
        if (now >= entry.expiresAt) {
            map.delete(key);
        }
    }

    while (map.size >= MAX_PERSISTENT_CACHE_ENTRIES) {
        const oldestKey = map.keys().next().value;
        if (!oldestKey) {
            break;
        }
        map.delete(oldestKey);
    }
};

export const createPersistentUrlCache = (namespace: CacheNamespace) => ({
    get(key: string): null | string | undefined {
        ensureDiskLoaded();
        const map = memoryCaches[namespace];
        const entry = map.get(key);
        if (!entry) {
            return undefined;
        }
        if (Date.now() >= entry.expiresAt) {
            map.delete(key);
            if (entry.url) {
                scheduleDiskFlush();
            }
            return undefined;
        }

        // Refresh insertion order for active keys
        map.delete(key);
        map.set(key, entry);
        return entry.url;
    },
    set(key: string, url: null | string) {
        ensureDiskLoaded();
        const map = memoryCaches[namespace];
        const now = Date.now();
        pruneNamespace(map, now);
        map.set(key, {
            expiresAt: now + (url ? POSITIVE_DISK_CACHE_TTL_MS : NEGATIVE_MEMORY_CACHE_TTL_MS),
            url,
        });
        if (url) {
            scheduleDiskFlush();
        }
    },
});

export const clearOnlineImageCache = async () => {
    memoryCaches.artist.clear();
    memoryCaches.album.clear();
    diskLoaded = true;
    diskDirty = false;
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }

    try {
        await fsPromises.rm(getCacheFilePath(), { force: true });
    } catch {
        // Ignore removal errors
    }
};

export const fetchItunesJson = async <T>(
    url: string,
    timeoutMs: number,
    warningLabel: string,
): Promise<null | T> => {
    try {
        const response = await net.fetch(url, {
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
            return null;
        }
        return (await response.json()) as T;
    } catch (error) {
        log.warn(warningLabel, {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
};

export const DEFAULT_ONLINE_IMAGE_SOURCES: ArtistImageSource[] = [
    ArtistImageSource.WIKIPEDIA,
    ArtistImageSource.JIOSAAVN,
    ArtistImageSource.ITUNES,
    ArtistImageSource.LAST_FM,
];

export const createConcurrencyLimiter = (maxConcurrent: number) => {
    let active = 0;
    const queue: Array<() => void> = [];

    return async <T>(fn: () => Promise<T>): Promise<T> => {
        if (active >= maxConcurrent) {
            await new Promise<void>((resolve) => {
                queue.push(resolve);
            });
        }

        active++;
        try {
            return await fn();
        } finally {
            active--;
            const next = queue.shift();
            next?.();
        }
    };
};

export const isValidHttpUrl = (value: unknown): value is string => {
    return (
        typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'))
    );
};

export const decodeHtmlEntities = (value: string): string => {
    return value
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
};

export const normalizeForCompare = (value: string): string => {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
};

export const cleanQueryTerm = (term: string, artist?: string): string => {
    if (!term) {
        return '';
    }

    let cleaned = term;
    if (artist && artist.trim()) {
        const escapedArtist = artist.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleaned = cleaned.replace(new RegExp(escapedArtist, 'gi'), '');
    }

    cleaned = cleaned.replace(
        /[:-]\s*(A Symphony|Remastered|Deluxe|Special|Bonus|Anniversary|Expanded|Live|Explicit).*/i,
        '',
    );
    cleaned = cleaned.replace(
        /[([][^)\]]*(?:remaster|deluxe|edition|anniversary|bonus|explicit|version|live|mono|stereo)[)\]]/gi,
        '',
    );

    return cleaned
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

export const isArtistMatch = (expectedArtist: string, candidateArtist?: string): boolean => {
    if (!candidateArtist || !expectedArtist) {
        return false;
    }

    const normExpected = normalizeForCompare(expectedArtist);
    const normCandidate = normalizeForCompare(candidateArtist);
    if (!normExpected || !normCandidate) {
        return false;
    }

    if (normCandidate === normExpected) {
        return true;
    }

    const strippedCandidate = candidateArtist.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const normStripped = normalizeForCompare(strippedCandidate);
    if (normStripped === normExpected) {
        return true;
    }

    if (
        normExpected.length >= 4 &&
        (normCandidate.includes(normExpected) || normExpected.includes(normCandidate))
    ) {
        return true;
    }

    const expectedParts = expectedArtist
        .split(/[,&/]/)
        .map((part) => normalizeForCompare(part))
        .filter((part) => part.length > 0);
    const candidateParts = candidateArtist
        .split(/[,&/]/)
        .map((part) => normalizeForCompare(part))
        .filter((part) => part.length > 0);

    return expectedParts.some((expectedPart) =>
        candidateParts.some(
            (candidatePart) =>
                candidatePart === expectedPart ||
                (expectedPart.length >= 4 &&
                    (candidatePart.includes(expectedPart) || expectedPart.includes(candidatePart))),
        ),
    );
};

export const isTermMatch = (expected: string, candidate?: string): boolean => {
    if (!expected || !candidate) {
        return false;
    }

    const normExpected = normalizeForCompare(expected);
    const normCandidate = normalizeForCompare(candidate);
    if (!normExpected || !normCandidate) {
        return false;
    }

    if (normCandidate.includes(normExpected) || normExpected.includes(normCandidate)) {
        return true;
    }

    const expectedWords = expected
        .toLowerCase()
        .split(/\s+/)
        .map((word) => normalizeForCompare(word))
        .filter((word) => word.length > 2);
    const candidateWords = candidate
        .toLowerCase()
        .split(/\s+/)
        .map((word) => normalizeForCompare(word))
        .filter((word) => word.length > 2);

    if (expectedWords.length === 0 || candidateWords.length === 0) {
        return false;
    }

    return expectedWords.some((word) => candidateWords.includes(word));
};
