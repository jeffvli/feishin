import { ipcMain, net } from 'electron';

import { resolveOnlineAlbumCover, type ResolveOnlineAlbumCoverParams } from './album-cover';
import {
    createConcurrencyLimiter,
    createPersistentUrlCache,
    decodeHtmlEntities,
    DEFAULT_ONLINE_IMAGE_SOURCES,
    fetchItunesJson,
    isArtistMatch,
    isValidHttpUrl,
    LASTFM_PLACEHOLDER_ID,
    USER_AGENT,
} from './shared';

import log from '/@/main/logger';
import { ArtistImageSource } from '/@/shared/types/domain-types';

export type { ResolveOnlineAlbumCoverParams };

export interface ResolveOnlineArtistImageParams {
    artist?: string;
    lastfmApiKey?: string;
    sources?: ArtistImageSource[];
}

const REQUEST_TIMEOUT_MS = 8000;
const ITUNES_PAGE_TIMEOUT_MS = 5000;
const MAX_CONCURRENT_LOOKUPS = 4;
const BROWSER_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const DEFAULT_ARTIST_IMAGE_SOURCES: ArtistImageSource[] = DEFAULT_ONLINE_IMAGE_SOURCES;

const runLimited = createConcurrencyLimiter(MAX_CONCURRENT_LOOKUPS);
const artistImageCache = createPersistentUrlCache('artist');
const inFlightLookups = new Map<string, Promise<null | string>>();

const fetchFromWikipedia = async (artist: string): Promise<null | string> => {
    const cleanArt = artist.trim();
    if (!cleanArt) {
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

            if (!isArtistMatch(cleanArt, data.title)) {
                return null;
            }

            const desc = (data.description || '').toLowerCase();
            const extract = (data.extract || '').toLowerCase();
            const isMusicArtist =
                /\b(singer|songwriter|musician|band|musical group|rock group|pop group|duo|trio|quartet|rapper|hip hop|disc jockey|\bdj\b|composer|conductor|orchestra|producer|vocalist|guitarist|pianist|drummer|violinist|playback|music director|record producer|recording artist|musical artist|discography)\b/i.test(
                    `${desc} ${extract}`,
                );

            return isMusicArtist ? imageUrl : null;
        } catch {
            return null;
        }
    };

    try {
        const directCandidates = [
            cleanArt,
            `${cleanArt} (musician)`,
            `${cleanArt} (band)`,
            `${cleanArt} (singer)`,
            `${cleanArt} (composer)`,
        ];

        for (const candidate of directCandidates) {
            const match = await evaluatePage(candidate);
            if (match) {
                return match;
            }
        }

        const searchTerms = `${cleanArt} musician singer band`;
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
        log.warn('Online artist image Wikipedia search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const fetchFromJioSaavn = async (artist: string): Promise<null | string> => {
    const cleanArt = artist.trim();
    if (!cleanArt) {
        return null;
    }

    const endpoints = [
        `https://www.jiosaavn.com/api.php?__call=search.getArtistResults&_format=json&_marker=0&cc=in&includeMetaTags=1&q=${encodeURIComponent(cleanArt)}`,
        `https://saavn.sumit.co/api/search/artists?query=${encodeURIComponent(cleanArt)}`,
    ];

    try {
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

                const matched = results.find((item) => {
                    const name = decodeHtmlEntities(String(item.name || item.title || ''));
                    return isArtistMatch(cleanArt, name);
                });
                if (!matched) {
                    continue;
                }

                let imageUrl: unknown;
                if (Array.isArray(matched.image) && matched.image.length > 0) {
                    const best = matched.image[matched.image.length - 1];
                    imageUrl = typeof best === 'string' ? best : best?.url || best?.link;
                } else if (typeof matched.image === 'string') {
                    imageUrl = matched.image.replace(
                        /([_-])(?:50x50|150x150)(\.[a-z]+)(?:$|\?)/i,
                        '$1500x500$2',
                    );
                }

                if (
                    isValidHttpUrl(imageUrl) &&
                    !/artist-default/i.test(imageUrl) &&
                    !/default-artist/i.test(imageUrl)
                ) {
                    return imageUrl;
                }
            } catch {
                continue;
            }
        }
    } catch (error) {
        log.warn('Online artist image JioSaavn search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const fetchFromItunes = async (artist: string): Promise<null | string> => {
    const cleanArt = artist.trim();
    if (!cleanArt) {
        return null;
    }

    const artistData = await fetchItunesJson<{
        results?: Array<{ artistLinkUrl?: string; artistName?: string }>;
    }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(cleanArt)}&entity=musicArtist&limit=5`,
        REQUEST_TIMEOUT_MS,
        'Online artist image iTunes search failed',
    );
    const matched = artistData?.results?.find((item) => isArtistMatch(cleanArt, item.artistName));
    if (matched?.artistLinkUrl && isValidHttpUrl(matched.artistLinkUrl)) {
        try {
            const pageResponse = await net.fetch(matched.artistLinkUrl, {
                headers: { 'User-Agent': BROWSER_USER_AGENT },
                signal: AbortSignal.timeout(ITUNES_PAGE_TIMEOUT_MS),
            });
            if (pageResponse.ok) {
                const html = await pageResponse.text();
                const ogMatch =
                    html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
                    html.match(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
                const imageUrl = ogMatch?.[1];
                if (isValidHttpUrl(imageUrl) && imageUrl.includes('mzstatic.com')) {
                    return imageUrl;
                }
            }
        } catch {
            // Apple Music artist HTML is unreachable or slow; fall through to iTunes search API
        }
    }

    for (const entity of ['album', 'song'] as const) {
        const searchData = await fetchItunesJson<{
            results?: Array<{ artistName?: string; artworkUrl100?: string }>;
        }>(
            `https://itunes.apple.com/search?term=${encodeURIComponent(cleanArt)}&entity=${entity}&limit=5`,
            REQUEST_TIMEOUT_MS,
            'Online artist image iTunes search failed',
        );
        const matchedResult = searchData?.results?.find((item) =>
            isArtistMatch(cleanArt, item.artistName),
        );
        const coverUrl = matchedResult?.artworkUrl100?.replace(
            /100x100bb\.jpg$/i,
            '1000x1000bb.jpg',
        );
        if (isValidHttpUrl(coverUrl)) {
            return coverUrl;
        }
    }

    return null;
};

const fetchFromLastfm = async (apiKey: string, artist: string): Promise<null | string> => {
    const trimmedKey = apiKey.trim();
    const cleanArt = artist.trim();
    if (!trimmedKey || !cleanArt) {
        return null;
    }

    try {
        const response = await net.fetch(
            `https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist=${encodeURIComponent(cleanArt)}&api_key=${encodeURIComponent(trimmedKey)}&format=json`,
            { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
        );
        if (!response.ok) {
            return null;
        }

        const data = (await response.json()) as {
            artist?: { image?: Array<{ '#text'?: string; size?: string }> };
        };
        const images = data.artist?.image;
        if (!Array.isArray(images) || images.length === 0) {
            return null;
        }

        const preferred =
            images.find((img) => img.size === 'extralarge' || img.size === 'mega') ||
            images[images.length - 1];
        const url = preferred?.['#text'];
        if (isValidHttpUrl(url) && !url.includes(LASTFM_PLACEHOLDER_ID)) {
            return url;
        }
    } catch (error) {
        log.warn('Online artist image Last.fm search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const resolveFromSources = async (
    sources: ArtistImageSource[],
    artist: string,
    lastfmApiKey: string,
): Promise<null | string> => {
    for (const source of sources) {
        if (source === ArtistImageSource.WIKIPEDIA) {
            const url = await fetchFromWikipedia(artist);
            if (url) {
                log.info('Resolved online artist image', { artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.JIOSAAVN) {
            const url = await fetchFromJioSaavn(artist);
            if (url) {
                log.info('Resolved online artist image', { artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.ITUNES) {
            const url = await fetchFromItunes(artist);
            if (url) {
                log.info('Resolved online artist image', { artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.LAST_FM) {
            const url = await fetchFromLastfm(lastfmApiKey, artist);
            if (url) {
                log.info('Resolved online artist image', { artist, source });
                return url;
            }
        }
    }

    return null;
};

export const resolveOnlineArtistImage = async ({
    artist = '',
    lastfmApiKey = '',
    sources = DEFAULT_ARTIST_IMAGE_SOURCES,
}: ResolveOnlineArtistImageParams): Promise<null | string> => {
    const cleanArtist = artist.trim();
    if (
        !cleanArtist ||
        cleanArtist.toLowerCase() === 'unknown artist' ||
        cleanArtist.toLowerCase() === 'various artists'
    ) {
        return null;
    }

    const activeSources = sources.length > 0 ? sources : DEFAULT_ARTIST_IMAGE_SOURCES;
    const cacheKey = [
        activeSources.join(','),
        cleanArtist.toLowerCase(),
        lastfmApiKey.trim() ? 'lfm' : 'nolfm',
    ].join('|');

    const cached = artistImageCache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }

    const existingLookup = inFlightLookups.get(cacheKey);
    if (existingLookup) {
        return existingLookup;
    }

    const lookupPromise = runLimited(async (): Promise<null | string> => {
        let resolvedUrl = await resolveFromSources(activeSources, cleanArtist, lastfmApiKey);

        if (!resolvedUrl && cleanArtist.includes(',')) {
            const primaryArtist = cleanArtist.split(',')[0].trim();
            if (primaryArtist) {
                resolvedUrl = await resolveFromSources(activeSources, primaryArtist, lastfmApiKey);
            }
        }

        artistImageCache.set(cacheKey, resolvedUrl);

        if (!resolvedUrl) {
            log.info('No online artist image found', {
                artist: cleanArtist,
                sources: activeSources,
            });
        }

        return resolvedUrl;
    }).finally(() => {
        inFlightLookups.delete(cacheKey);
    });

    inFlightLookups.set(cacheKey, lookupPromise);
    return lookupPromise;
};

ipcMain.handle(
    'artist-image-resolve-online',
    async (_event, params: ResolveOnlineArtistImageParams) => {
        return resolveOnlineArtistImage(params);
    },
);

ipcMain.handle(
    'artist-image-resolve-album',
    async (_event, params: ResolveOnlineAlbumCoverParams) => {
        return resolveOnlineAlbumCover(params);
    },
);
