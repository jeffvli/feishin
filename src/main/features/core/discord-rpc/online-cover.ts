import { app, net } from 'electron';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';

import log from '/@/main/logger';
import { DiscordArtSource } from '/@/shared/types/domain-types';

export interface ResolveOnlineCoverParams {
    album?: string;
    artist?: string;
    lastfmApiKey?: string;
    sources?: DiscordArtSource[];
    title?: string;
}

interface CachedOnlineCoverEntry {
    resolvedAt: number;
    url: string;
}

const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const DISK_FLUSH_DELAY_MS = 1500;
const CACHE_FILE_NAME = 'discord-online-cover-cache.json';
const USER_AGENT = 'Feishin/1.0 (https://github.com/jeffvli/feishin)';

export const DEFAULT_DISCORD_ART_SOURCES: DiscordArtSource[] = [
    DiscordArtSource.WIKIPEDIA,
    DiscordArtSource.JIOSAAVN,
    DiscordArtSource.ITUNES,
    DiscordArtSource.LAST_FM,
];

const onlineCoverCache = new Map<string, CachedOnlineCoverEntry>();
const inFlightLookups = new Map<string, Promise<null | string>>();
let diskLoaded = false;
let diskDirty = false;
let quitHookRegistered = false;
let flushTimer: null | ReturnType<typeof setTimeout> = null;

const getCacheFilePath = () => path.join(app.getPath('userData'), CACHE_FILE_NAME);

const serializeCache = (): Record<string, CachedOnlineCoverEntry> => {
    const now = Date.now();
    const record: Record<string, CachedOnlineCoverEntry> = {};
    for (const [key, entry] of onlineCoverCache.entries()) {
        if (entry.url && now - entry.resolvedAt < CACHE_TTL_MS) {
            record[key] = entry;
        }
    }
    return record;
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
        fs.writeFileSync(getCacheFilePath(), JSON.stringify(serializeCache()), 'utf8');
    } catch (error) {
        log.warn('Failed to flush Discord RPC online cover cache', {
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
                fsPromises.writeFile(getCacheFilePath(), JSON.stringify(serializeCache()), 'utf8'),
            )
            .catch((error) => {
                log.warn('Failed to write Discord RPC online cover cache', {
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
        const parsed = JSON.parse(raw) as Record<string, CachedOnlineCoverEntry>;
        if (!parsed || typeof parsed !== 'object') {
            return;
        }

        for (const [key, entry] of Object.entries(parsed)) {
            if (
                entry &&
                typeof entry.url === 'string' &&
                typeof entry.resolvedAt === 'number' &&
                now - entry.resolvedAt < CACHE_TTL_MS &&
                onlineCoverCache.size < MAX_CACHE_ENTRIES
            ) {
                onlineCoverCache.set(key, entry);
            }
        }
    } catch {
        // Cache file does not exist yet or is malformed
    }
};

export const clearDiscordOnlineCoverCache = async () => {
    onlineCoverCache.clear();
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

const isValidHttpUrl = (value: unknown): value is string => {
    return (
        typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'))
    );
};

const decodeHtmlEntities = (value: string): string => {
    return value
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
};

const cleanQueryTerm = (term: string, artist?: string): string => {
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

const normalizeForCompare = (value: string): string => {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
};

const isArtistMatch = (expectedArtist: string, candidateArtist?: string): boolean => {
    if (!candidateArtist || !expectedArtist) {
        return false;
    }

    const normExpected = normalizeForCompare(expectedArtist);
    const normCandidate = normalizeForCompare(candidateArtist);
    if (!normExpected || !normCandidate) {
        return false;
    }

    if (normCandidate.includes(normExpected) || normExpected.includes(normCandidate)) {
        return true;
    }

    const expectedParts = expectedArtist
        .split(/[,&/]/)
        .map((part) => normalizeForCompare(part))
        .filter(Boolean);
    const candidateParts = candidateArtist
        .split(/[,&/]/)
        .map((part) => normalizeForCompare(part))
        .filter(Boolean);

    return expectedParts.some((expectedPart) =>
        candidateParts.some(
            (candidatePart) =>
                candidatePart.includes(expectedPart) || expectedPart.includes(candidatePart),
        ),
    );
};

const isTermMatch = (expected: string, candidate?: string): boolean => {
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

const pruneCache = (now: number) => {
    for (const [key, entry] of onlineCoverCache.entries()) {
        if (now - entry.resolvedAt >= CACHE_TTL_MS) {
            onlineCoverCache.delete(key);
        }
    }

    while (onlineCoverCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = onlineCoverCache.keys().next().value;
        if (!oldestKey) {
            break;
        }
        onlineCoverCache.delete(oldestKey);
    }
};

const fetchFromItunes = async (
    artist: string,
    album: string,
    title: string,
): Promise<null | string> => {
    try {
        const cleanArt = artist.split(',')[0].trim();
        const cleanAlb = cleanQueryTerm(album, cleanArt);
        const cleanTit = cleanQueryTerm(title, cleanArt);

        if (cleanAlb.length > 1) {
            const albumQuery = `${cleanArt} ${cleanAlb}`.trim();
            const response = await net.fetch(
                `https://itunes.apple.com/search?term=${encodeURIComponent(albumQuery)}&entity=album&limit=8`,
                { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
            );

            if (response.ok) {
                const data = (await response.json()) as {
                    results?: Array<{
                        artistName?: string;
                        artworkUrl100?: string;
                        collectionName?: string;
                    }>;
                };
                const matched = data.results?.find(
                    (item) =>
                        isArtistMatch(artist, item.artistName) &&
                        isTermMatch(cleanAlb, item.collectionName),
                );
                const coverUrl = matched?.artworkUrl100?.replace(
                    /100x100bb\.jpg$/,
                    '1000x1000bb.jpg',
                );
                if (isValidHttpUrl(coverUrl)) {
                    return coverUrl;
                }
            }
        }

        if (cleanTit.length > 1) {
            const songQuery = `${cleanArt} ${cleanTit}`.trim();
            const response = await net.fetch(
                `https://itunes.apple.com/search?term=${encodeURIComponent(songQuery)}&entity=song&limit=8`,
                { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
            );

            if (response.ok) {
                const data = (await response.json()) as {
                    results?: Array<{
                        artistName?: string;
                        artworkUrl100?: string;
                        collectionName?: string;
                        trackName?: string;
                    }>;
                };
                const results = data.results || [];
                const matched =
                    (cleanAlb
                        ? results.find(
                              (item) =>
                                  isArtistMatch(artist, item.artistName) &&
                                  isTermMatch(cleanTit, item.trackName) &&
                                  isTermMatch(cleanAlb, item.collectionName),
                          )
                        : undefined) ||
                    results.find((item) => {
                        if (!isArtistMatch(artist, item.artistName)) {
                            return false;
                        }
                        if (cleanTit && isTermMatch(cleanTit, item.trackName)) {
                            return true;
                        }
                        return Boolean(cleanAlb && isTermMatch(cleanAlb, item.collectionName));
                    });
                const coverUrl = matched?.artworkUrl100?.replace(
                    /100x100bb\.jpg$/,
                    '1000x1000bb.jpg',
                );
                if (isValidHttpUrl(coverUrl)) {
                    return coverUrl;
                }
            }
        }
    } catch (error) {
        log.warn('Discord RPC iTunes cover search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const fetchFromWikipedia = async (
    artist: string,
    album: string,
    title: string,
): Promise<null | string> => {
    try {
        const cleanArt = artist.split(',')[0].trim();
        const cleanAlb = cleanQueryTerm(album, cleanArt);
        const cleanTit = cleanQueryTerm(title, cleanArt);

        if (!cleanAlb && !cleanTit) {
            return null;
        }

        const headers = { 'User-Agent': USER_AGENT };

        const evaluatePage = async (pageTitle: string): Promise<null | string> => {
            try {
                const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`;
                const response = await net.fetch(summaryUrl, {
                    headers,
                    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                });
                if (!response.ok) {
                    return null;
                }

                const data = (await response.json()) as {
                    description?: string;
                    extract?: string;
                    originalimage?: { source?: string };
                    thumbnail?: { source?: string };
                    title?: string;
                    type?: string;
                };

                if (data.type === 'disambiguation') {
                    return null;
                }

                const imageUrl = data.originalimage?.source || data.thumbnail?.source;
                if (!isValidHttpUrl(imageUrl) || /\.svg(?:$|\?)/i.test(imageUrl)) {
                    return null;
                }

                const desc = (data.description || '').toLowerCase();
                const extract = (data.extract || '').toLowerCase();
                const resolvedTitle = (data.title || '').toLowerCase();

                const isBioOnly =
                    /\b(singer|songwriter|musician|band|group|rapper|disc jockey|composer|orchestra)\b/i.test(
                        desc,
                    ) && !/\b(album|soundtrack|ep|single|song|discography)\b/i.test(desc);
                if (isBioOnly) {
                    return null;
                }

                const artistWords = cleanArt
                    .toLowerCase()
                    .split(/\s+/)
                    .filter((word) => word.length > 2);
                let matchesArtist = false;
                if (artistWords.length > 0) {
                    matchesArtist = artistWords.some(
                        (word) =>
                            extract.includes(word) ||
                            desc.includes(word) ||
                            resolvedTitle.includes(word),
                    );
                } else {
                    const shortArtist = cleanArt.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    if (shortArtist) {
                        const wordBoundary = new RegExp(`\\b${shortArtist}\\b`, 'i');
                        matchesArtist =
                            wordBoundary.test(data.extract || '') ||
                            wordBoundary.test(data.description || '') ||
                            wordBoundary.test(data.title || '');
                    }
                }
                if (!matchesArtist) {
                    return null;
                }

                if (
                    cleanAlb &&
                    !isTermMatch(cleanAlb, data.title) &&
                    !extract.includes(cleanAlb.toLowerCase()) &&
                    !resolvedTitle.includes(cleanAlb.toLowerCase())
                ) {
                    return null;
                }

                const isMusic =
                    /album|soundtrack|extended play|\bep\b|single|record|studio album|rock opera|song\b/i.test(
                        `${desc} ${extract}`,
                    );
                return isMusic ? imageUrl : null;
            } catch {
                return null;
            }
        };

        if (cleanAlb) {
            const directCandidates = [
                `${cleanAlb} (${cleanArt} album)`,
                `${cleanAlb} (album)`,
                cleanAlb,
            ];

            for (const candidate of directCandidates) {
                const match = await evaluatePage(candidate);
                if (match) {
                    return match;
                }
            }
        }

        const searchTerms = cleanAlb
            ? `${cleanAlb} ${cleanArt} album`
            : `${cleanTit} ${cleanArt} song`;
        const searchResponse = await net.fetch(
            `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchTerms)}&format=json&origin=*`,
            {
                headers,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            },
        );

        if (searchResponse.ok) {
            const searchData = (await searchResponse.json()) as {
                query?: { search?: Array<{ title?: string }> };
            };
            const results = searchData.query?.search || [];
            for (const item of results.slice(0, 4)) {
                if (!item.title) {
                    continue;
                }
                const match = await evaluatePage(item.title);
                if (match) {
                    return match;
                }
            }
        }
    } catch (error) {
        log.warn('Discord RPC Wikipedia cover search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const extractJioSaavnArtist = (item: any): string => {
    if (typeof item.primaryArtists === 'string' && item.primaryArtists) {
        return item.primaryArtists;
    }

    if (typeof item.primary_artists === 'string' && item.primary_artists) {
        return item.primary_artists;
    }

    if (Array.isArray(item.artists?.primary)) {
        return item.artists.primary
            .map((artist: { name?: string }) => artist?.name || '')
            .filter(Boolean)
            .join(', ');
    }

    return item.singers || item.artist || '';
};

const fetchFromJioSaavn = async (
    artist: string,
    album: string,
    title: string,
): Promise<null | string> => {
    try {
        const cleanArt = artist.split(',')[0].trim();
        const cleanAlb = cleanQueryTerm(album, cleanArt);
        const cleanTit = cleanQueryTerm(title, cleanArt);
        const query = `${cleanArt} ${cleanTit || cleanAlb}`.trim();
        if (!query) {
            return null;
        }

        const endpoints = [
            `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&q=${encodeURIComponent(query)}`,
            `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(query)}`,
            `https://saavn.dev/api/search/songs?query=${encodeURIComponent(query)}`,
        ];

        for (const endpoint of endpoints) {
            try {
                const response = await net.fetch(endpoint, {
                    headers: { 'User-Agent': USER_AGENT },
                    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                });
                if (!response.ok) {
                    continue;
                }

                const data = (await response.json()) as {
                    data?: { results?: any[] };
                    results?: any[];
                };
                const results = data.data?.results || data.results;
                if (!Array.isArray(results) || results.length === 0) {
                    continue;
                }

                const parsedResults = results.map((item) => ({
                    item,
                    itemAlbum: decodeHtmlEntities(String(item.album?.name || item.album || '')),
                    itemArtist: decodeHtmlEntities(extractJioSaavnArtist(item)),
                    itemTitle: decodeHtmlEntities(
                        String(item.name || item.title || item.song || ''),
                    ),
                }));

                const matchedEntry =
                    (cleanAlb
                        ? parsedResults.find(
                              ({ itemAlbum, itemArtist, itemTitle }) =>
                                  isArtistMatch(artist, itemArtist) &&
                                  isTermMatch(cleanAlb, itemAlbum) &&
                                  (!cleanTit || isTermMatch(cleanTit, itemTitle)),
                          )
                        : undefined) ||
                    parsedResults.find(({ itemAlbum, itemArtist, itemTitle }) => {
                        if (!isArtistMatch(artist, itemArtist)) {
                            return false;
                        }
                        if (cleanTit && isTermMatch(cleanTit, itemTitle)) {
                            return true;
                        }
                        return Boolean(cleanAlb && isTermMatch(cleanAlb, itemAlbum));
                    });

                const matched = matchedEntry?.item;
                if (!matched) {
                    continue;
                }

                let coverUrl: unknown;
                if (Array.isArray(matched.image) && matched.image.length > 0) {
                    const best = matched.image[matched.image.length - 1];
                    coverUrl = typeof best === 'string' ? best : best?.url || best?.link;
                } else if (typeof matched.image === 'string') {
                    coverUrl = matched.image.replace(/(?:50x50|150x150)\.jpg$/, '500x500.jpg');
                }

                if (isValidHttpUrl(coverUrl)) {
                    return coverUrl;
                }
            } catch {
                continue;
            }
        }
    } catch (error) {
        log.warn('Discord RPC JioSaavn cover search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const pickLastfmImage = (images?: Array<{ '#text'?: string; size?: string }>): null | string => {
    if (!Array.isArray(images) || images.length === 0) {
        return null;
    }

    const preferred =
        images.find((img) => img.size === 'extralarge' || img.size === 'mega') ||
        images[images.length - 1];
    const url = preferred?.['#text'];
    return isValidHttpUrl(url) ? url : null;
};

const fetchFromLastfm = async (
    apiKey: string,
    artist: string,
    album: string,
    title: string,
): Promise<null | string> => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey || !artist) {
        return null;
    }

    try {
        const cleanAlb = cleanQueryTerm(album, artist);
        if (cleanAlb && cleanAlb !== 'Unknown Album') {
            const response = await net.fetch(
                `https://ws.audioscrobbler.com/2.0/?method=album.getinfo&api_key=${encodeURIComponent(trimmedKey)}&artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(cleanAlb)}&format=json`,
                { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
            );

            if (response.ok) {
                const data = (await response.json()) as {
                    album?: { image?: Array<{ '#text'?: string; size?: string }> };
                };
                const imageUrl = pickLastfmImage(data.album?.image);
                if (imageUrl) {
                    return imageUrl;
                }
            }
        }

        const cleanTit = cleanQueryTerm(title, artist);
        if (cleanTit) {
            const response = await net.fetch(
                `https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=${encodeURIComponent(trimmedKey)}&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(cleanTit)}&format=json`,
                { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
            );

            if (response.ok) {
                const data = (await response.json()) as {
                    track?: { album?: { image?: Array<{ '#text'?: string; size?: string }> } };
                };
                const imageUrl = pickLastfmImage(data.track?.album?.image);
                if (imageUrl) {
                    return imageUrl;
                }
            }
        }
    } catch (error) {
        log.warn('Discord RPC Last.fm cover search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const resolveFromSources = async (
    sources: DiscordArtSource[],
    artist: string,
    album: string,
    title: string,
    lastfmApiKey: string,
): Promise<null | string> => {
    for (const source of sources) {
        if (source === DiscordArtSource.ITUNES) {
            const url = await fetchFromItunes(artist, album, title);
            if (url) {
                log.info('Discord RPC resolved online cover', { album, artist, source });
                return url;
            }
        } else if (source === DiscordArtSource.WIKIPEDIA) {
            const url = await fetchFromWikipedia(artist, album, title);
            if (url) {
                log.info('Discord RPC resolved online cover', { album, artist, source });
                return url;
            }
        } else if (source === DiscordArtSource.JIOSAAVN) {
            const url = await fetchFromJioSaavn(artist, album, title);
            if (url) {
                log.info('Discord RPC resolved online cover', { album, artist, source });
                return url;
            }
        } else if (source === DiscordArtSource.LAST_FM) {
            const url = await fetchFromLastfm(lastfmApiKey, artist, album, title);
            if (url) {
                log.info('Discord RPC resolved online cover', { album, artist, source });
                return url;
            }
        }
    }

    return null;
};

export const resolveOnlineCover = async ({
    album = '',
    artist = '',
    lastfmApiKey = '',
    sources = DEFAULT_DISCORD_ART_SOURCES,
    title = '',
}: ResolveOnlineCoverParams): Promise<null | string> => {
    const cleanArtist = artist.trim() === 'Unknown Artist' ? '' : artist.trim();
    const cleanAlbum = album.trim() === 'Unknown Album' ? '' : album.trim();
    const cleanTitle = title.trim();

    if (!cleanArtist || (!cleanAlbum && !cleanTitle) || sources.length === 0) {
        return null;
    }

    const cacheKey = [
        cleanArtist.toLowerCase(),
        (cleanAlbum || cleanTitle).toLowerCase(),
        sources.join(','),
        lastfmApiKey.trim() ? 'lfm' : 'nolfm',
    ].join('::');

    ensureDiskLoaded();
    const cached = onlineCoverCache.get(cacheKey);
    if (cached) {
        if (Date.now() - cached.resolvedAt < CACHE_TTL_MS) {
            onlineCoverCache.delete(cacheKey);
            onlineCoverCache.set(cacheKey, cached);
            return cached.url;
        }
        onlineCoverCache.delete(cacheKey);
        scheduleDiskFlush();
    }

    const existingLookup = inFlightLookups.get(cacheKey);
    if (existingLookup) {
        return existingLookup;
    }

    const lookupPromise = (async (): Promise<null | string> => {
        let resolved = await resolveFromSources(
            sources,
            cleanArtist,
            cleanAlbum,
            cleanTitle,
            lastfmApiKey,
        );

        if (!resolved && cleanArtist.includes(',')) {
            const primaryArtist = cleanArtist.split(',')[0].trim();
            if (primaryArtist) {
                resolved = await resolveFromSources(
                    sources,
                    primaryArtist,
                    cleanAlbum,
                    cleanTitle,
                    lastfmApiKey,
                );
            }
        }

        if (resolved) {
            const now = Date.now();
            pruneCache(now);
            onlineCoverCache.set(cacheKey, {
                resolvedAt: now,
                url: resolved,
            });
            scheduleDiskFlush();
        }

        return resolved;
    })().finally(() => {
        inFlightLookups.delete(cacheKey);
    });

    inFlightLookups.set(cacheKey, lookupPromise);
    return lookupPromise;
};
