import { net } from 'electron';

import {
    cleanQueryTerm,
    createConcurrencyLimiter,
    createPersistentUrlCache,
    decodeHtmlEntities,
    DEFAULT_ONLINE_IMAGE_SOURCES,
    fetchItunesJson,
    isArtistMatch,
    isTermMatch,
    isValidHttpUrl,
    LASTFM_PLACEHOLDER_ID,
    USER_AGENT,
} from './shared';

import log from '/@/main/logger';
import { ArtistImageSource } from '/@/shared/types/domain-types';

export interface ResolveOnlineAlbumCoverParams {
    album?: string;
    artist?: string;
    lastfmApiKey?: string;
    sources?: ArtistImageSource[];
    title?: string;
}

const REQUEST_TIMEOUT_MS = 8000;
const MAX_CONCURRENT_LOOKUPS = 4;

const runLimited = createConcurrencyLimiter(MAX_CONCURRENT_LOOKUPS);
const albumCoverCache = createPersistentUrlCache('album');
const inFlightLookups = new Map<string, Promise<null | string>>();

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

                if (cleanArt) {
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
            const directCandidates = cleanArt
                ? [`${cleanAlb} (${cleanArt} album)`, `${cleanAlb} (album)`, cleanAlb]
                : [`${cleanAlb} (album)`, cleanAlb];

            for (const candidate of directCandidates) {
                const match = await evaluatePage(candidate);
                if (match) {
                    return match;
                }
            }
        }

        const searchTerms = cleanAlb
            ? `${cleanAlb} ${cleanArt} album`.trim()
            : `${cleanTit} ${cleanArt} song`.trim();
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
        log.warn('Online album cover Wikipedia search failed', {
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
                                  (!artist || isArtistMatch(artist, itemArtist)) &&
                                  isTermMatch(cleanAlb, itemAlbum) &&
                                  (!cleanTit || isTermMatch(cleanTit, itemTitle)),
                          )
                        : undefined) ||
                    parsedResults.find(({ itemAlbum, itemArtist, itemTitle }) => {
                        if (artist && !isArtistMatch(artist, itemArtist)) {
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
        log.warn('Online album cover JioSaavn search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const fetchFromItunes = async (
    artist: string,
    album: string,
    title: string,
): Promise<null | string> => {
    const cleanArt = artist.split(',')[0].trim();
    const cleanAlb = cleanQueryTerm(album, cleanArt);
    const cleanTit = cleanQueryTerm(title, cleanArt);

    if (cleanAlb.length > 1) {
        const albumQuery = `${cleanArt} ${cleanAlb}`.trim();
        const data = await fetchItunesJson<{
            results?: Array<{
                artistName?: string;
                artworkUrl100?: string;
                collectionName?: string;
            }>;
        }>(
            `https://itunes.apple.com/search?term=${encodeURIComponent(albumQuery)}&entity=album&limit=8`,
            REQUEST_TIMEOUT_MS,
            'Online album cover iTunes search failed',
        );

        const matched = data?.results?.find(
            (item) =>
                (!artist || isArtistMatch(artist, item.artistName)) &&
                isTermMatch(cleanAlb, item.collectionName),
        );
        const coverUrl = matched?.artworkUrl100?.replace(/100x100bb\.jpg$/i, '1000x1000bb.jpg');
        if (isValidHttpUrl(coverUrl)) {
            return coverUrl;
        }
    }

    if (cleanTit.length > 1) {
        const songQuery = `${cleanArt} ${cleanTit}`.trim();
        const data = await fetchItunesJson<{
            results?: Array<{
                artistName?: string;
                artworkUrl100?: string;
                collectionName?: string;
                trackName?: string;
            }>;
        }>(
            `https://itunes.apple.com/search?term=${encodeURIComponent(songQuery)}&entity=song&limit=8`,
            REQUEST_TIMEOUT_MS,
            'Online album cover iTunes search failed',
        );

        const results = data?.results || [];
        const matched =
            (cleanAlb
                ? results.find(
                      (item) =>
                          (!artist || isArtistMatch(artist, item.artistName)) &&
                          isTermMatch(cleanTit, item.trackName) &&
                          isTermMatch(cleanAlb, item.collectionName),
                  )
                : undefined) ||
            results.find((item) => {
                if (artist && !isArtistMatch(artist, item.artistName)) {
                    return false;
                }
                if (cleanTit && isTermMatch(cleanTit, item.trackName)) {
                    return true;
                }
                return Boolean(cleanAlb && isTermMatch(cleanAlb, item.collectionName));
            });
        const coverUrl = matched?.artworkUrl100?.replace(/100x100bb\.jpg$/i, '1000x1000bb.jpg');
        if (isValidHttpUrl(coverUrl)) {
            return coverUrl;
        }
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
    if (!isValidHttpUrl(url) || url.includes(LASTFM_PLACEHOLDER_ID)) {
        return null;
    }

    return url;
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
        log.warn('Online album cover Last.fm search failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }

    return null;
};

const resolveFromSources = async (
    sources: ArtistImageSource[],
    artist: string,
    album: string,
    title: string,
    lastfmApiKey: string,
): Promise<null | string> => {
    for (const source of sources) {
        if (source === ArtistImageSource.WIKIPEDIA) {
            const url = await fetchFromWikipedia(artist, album, title);
            if (url) {
                log.info('Resolved online album cover', { album, artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.JIOSAAVN) {
            const url = await fetchFromJioSaavn(artist, album, title);
            if (url) {
                log.info('Resolved online album cover', { album, artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.ITUNES) {
            const url = await fetchFromItunes(artist, album, title);
            if (url) {
                log.info('Resolved online album cover', { album, artist, source });
                return url;
            }
        } else if (source === ArtistImageSource.LAST_FM) {
            const url = await fetchFromLastfm(lastfmApiKey, artist, album, title);
            if (url) {
                log.info('Resolved online album cover', { album, artist, source });
                return url;
            }
        }
    }

    return null;
};

export const resolveOnlineAlbumCover = async ({
    album = '',
    artist = '',
    lastfmApiKey = '',
    sources = DEFAULT_ONLINE_IMAGE_SOURCES,
    title = '',
}: ResolveOnlineAlbumCoverParams): Promise<null | string> => {
    const cleanArtist = artist.trim();
    const cleanAlbum = album.trim();
    const cleanTitle = title.trim();

    if (!cleanAlbum && !cleanTitle) {
        return null;
    }

    const activeSources = sources.length > 0 ? sources : DEFAULT_ONLINE_IMAGE_SOURCES;
    const cacheKey = [
        activeSources.join(','),
        cleanArtist.toLowerCase(),
        cleanAlbum.toLowerCase(),
        cleanTitle.toLowerCase(),
        lastfmApiKey.trim() ? 'lfm' : 'nolfm',
    ].join('|');

    const cached = albumCoverCache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }

    const existingLookup = inFlightLookups.get(cacheKey);
    if (existingLookup) {
        return existingLookup;
    }

    const lookupPromise = runLimited(async (): Promise<null | string> => {
        let resolvedUrl = await resolveFromSources(
            activeSources,
            cleanArtist,
            cleanAlbum,
            cleanTitle,
            lastfmApiKey,
        );

        if (!resolvedUrl && cleanArtist.includes(',')) {
            const primaryArtist = cleanArtist.split(',')[0].trim();
            if (primaryArtist) {
                resolvedUrl = await resolveFromSources(
                    activeSources,
                    primaryArtist,
                    cleanAlbum,
                    cleanTitle,
                    lastfmApiKey,
                );
            }
        }

        albumCoverCache.set(cacheKey, resolvedUrl);

        return resolvedUrl;
    }).finally(() => {
        inFlightLookups.delete(cacheKey);
    });

    inFlightLookups.set(cacheKey, lookupPromise);
    return lookupPromise;
};
