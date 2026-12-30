import { api } from '/@/renderer/api';
import { runStackRequest } from '/@/renderer/features/artists/api/stack-requests';
import { hasFeature, sortAlbumList } from '/@/shared/api/utils';
import {
    Album,
    AlbumListSort,
    ServerListItemWithCredential,
    ServerType,
    SortOrder,
} from '/@/shared/types/domain-types';
import { ServerFeature } from '/@/shared/types/features-types';

const BATCH_DELAY_MS = 12;
const MAX_ARTISTS = 8;
export const MAX_CANDIDATES = 10;

interface Batch {
    controller: AbortController;
    requests: Set<{ options: StackRequest; result: PromiseWithResolvers<Album[]> }>;
}

interface StackRequest {
    artistId: string;
    maxAlbums: number;
    server: ServerListItemWithCredential;
    signal: AbortSignal;
    sortBy: AlbumListSort;
    sortOrder: SortOrder;
}

const batches = new Map<string, Batch>();

export async function fetchStackAlbums(options: StackRequest): Promise<Album[]> {
    const { artistId, maxAlbums, server, signal, sortBy, sortOrder } = options;
    signal.throwIfAborted();

    // Jellyfin's ArtistIds filter can include credits missing from the returned album.
    if (server.type === ServerType.JELLYFIN) {
        const localSort = sortBy === AlbumListSort.SONG_COUNT;
        const limit = localSort ? MAX_CANDIDATES : maxAlbums;
        const { items } = await runStackRequest(signal, () =>
            getPage(options, signal, [artistId], limit),
        );
        const albums = items.filter((album) => album.imageId);
        return localSort ? sortAlbumList(albums, sortBy, sortOrder).slice(0, maxAlbums) : albums;
    }

    if (server.type !== ServerType.NAVIDROME) {
        throw new Error('Unsupported album stack server');
    }
    if (!hasFeature(server, ServerFeature.BFR)) {
        return getCandidates(options);
    }

    const key = JSON.stringify([server.id, server.musicFolderId, sortBy, sortOrder]);
    let batch = batches.get(key);
    if (!batch || batch.controller.signal.aborted || batch.requests.size === MAX_ARTISTS) {
        const next: Batch = { controller: new AbortController(), requests: new Set() };
        batches.set(key, next);
        setTimeout(() => {
            if (batches.get(key) === next) {
                batches.delete(key);
            }
            if (next.requests.size) {
                void flushBatch(next, options);
            }
        }, BATCH_DELAY_MS);
        batch = next;
    }

    const { controller, requests } = batch;
    const request = { options, result: Promise.withResolvers<Album[]>() };
    const cancel = () => {
        requests.delete(request);
        request.result.reject(signal.reason);
        if (!requests.size) {
            controller.abort();
        }
    };
    requests.add(request);
    signal.addEventListener('abort', cancel, { once: true });
    try {
        return await request.result.promise;
    } finally {
        signal.removeEventListener('abort', cancel);
    }
}

async function flushBatch({ controller, requests }: Batch, options: StackRequest) {
    const { signal } = controller;
    try {
        const { items, multiple, truncated } = await runStackRequest(signal, async () => {
            // Rebuild the filter at dispatch so artists that left the viewport cost nothing.
            const artistIds = new Set<string>();
            for (const request of requests) {
                artistIds.add(request.options.artistId);
            }
            const limit = artistIds.size * MAX_CANDIDATES;
            const page = await getPage(options, signal, [...artistIds], limit);
            const total = page.totalRecordCount;
            return {
                items: page.items,
                multiple: artistIds.size > 1,
                truncated: total ? total > page.items.length : page.items.length === limit,
            };
        });

        for (const { options: artist, result } of requests) {
            const matches = ({ id }: { id: string }) => id === artist.artistId;
            const albums: Album[] = [];
            let seen = 0;
            let knownCovers = 0;
            for (const album of items) {
                if (multiple && !album.albumArtists.some(matches) && !album.artists.some(matches)) {
                    continue;
                }
                seen++;
                if (album.hasCoverArt !== false) {
                    albums.push(album);
                }
                if (album.hasCoverArt) {
                    knownCovers++;
                }
                if (seen === MAX_CANDIDATES) {
                    break;
                }
            }

            // A prolific artist can exhaust the shared page. Fetch only the missing suffix.
            if (truncated && seen < MAX_CANDIDATES && knownCovers < artist.maxAlbums) {
                result.resolve(getCandidates(artist, seen, albums));
            } else {
                result.resolve(albums);
            }
        }
    } catch (error) {
        for (const { result } of requests) {
            result.reject(error);
        }
    }
}

async function getCandidates(options: StackRequest, startIndex = 0, albums: Album[] = []) {
    const { artistId, signal } = options;
    const { items } = await runStackRequest(signal, () =>
        getPage(options, signal, [artistId], MAX_CANDIDATES - startIndex, startIndex),
    );
    for (const album of items) {
        if (album.hasCoverArt !== false) {
            albums.push(album);
        }
    }
    return albums;
}

function getPage(
    { server, sortBy, sortOrder }: StackRequest,
    signal: AbortSignal,
    artistIds: string[],
    limit: number,
    startIndex = 0,
) {
    return api.controller.getAlbumList({
        apiClientProps: { serverId: server.id, signal },
        query: {
            artistIds,
            hasCoverArt: server.type === ServerType.JELLYFIN ? true : undefined,
            limit,
            musicFolderId: server.musicFolderId,
            sortBy,
            sortOrder,
            startIndex,
        },
    });
}
