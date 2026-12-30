import { queryOptions, useQueries, useQueryClient, UseQueryOptions } from '@tanstack/react-query';
import { useMemo } from 'react';

import { api } from '/@/renderer/api';
import { getNavidromeCoverTimestamp } from '/@/renderer/api/navidrome/navidrome-controller';
import { queryKeys } from '/@/renderer/api/query-keys';
import { fetchStackAlbums, MAX_CANDIDATES } from '/@/renderer/features/artists/api/stack-albums';
import { runStackRequest } from '/@/renderer/features/artists/api/stack-requests';
import {
    ArtistCoverStackSort,
    type ArtistCoverStackSortType,
} from '/@/renderer/store/settings.store';
import { hasFeature, sortAlbumList } from '/@/shared/api/utils';
import {
    Album,
    AlbumArtist,
    AlbumArtistDetailResponse,
    AlbumListSort,
    ServerListItemWithCredential,
    ServerType,
    SortOrder,
} from '/@/shared/types/domain-types';
import { ServerFeature } from '/@/shared/types/features-types';

const STACK_CACHE_MS = 5 * 60 * 1000;
const STACK_QUERY_OPTIONS = {
    gcTime: STACK_CACHE_MS,
    retry: false,
    staleTime: STACK_CACHE_MS,
    throwOnError: false,
};

const STACK_SORTS: Record<ArtistCoverStackSortType, AlbumListSort> = {
    [ArtistCoverStackSort.DATE_ADDED]: AlbumListSort.RECENTLY_ADDED,
    [ArtistCoverStackSort.PLAY_COUNT]: AlbumListSort.PLAY_COUNT,
    [ArtistCoverStackSort.RELEASE]: AlbumListSort.RELEASE_DATE,
    [ArtistCoverStackSort.SIZE]: AlbumListSort.SONG_COUNT,
};

export type StackArtist = Partial<Omit<AlbumArtist, '_itemType'>> & Pick<AlbumArtist, 'id'>;

interface StackOptions {
    albums?: Album[];
    artist: StackArtist;
    failedAlbums: string[];
    maxAlbums: number;
    preferArtistCover: boolean;
    server: ServerListItemWithCredential;
    sortBy: ArtistCoverStackSortType;
    sortOrder: SortOrder;
}

const timestampQuery = (server: ServerListItemWithCredential, imageId: null | string) =>
    queryOptions({
        ...STACK_QUERY_OPTIONS,
        queryFn: ({ signal }) =>
            runStackRequest(signal, () => getNavidromeCoverTimestamp(server, imageId, signal)),
        queryKey: queryKeys.albums.coverTimestamp(server.id, imageId),
    });

const stackQuery = (options: StackOptions, sortBy: AlbumListSort) => {
    const { artist, maxAlbums, server, sortOrder } = options;
    const artistId = artist.id;
    const isSubsonic = server.type === ServerType.SUBSONIC;

    // Subsonic returns the entire discography with the artist. Share it across sorts and detail views.
    return queryOptions<Album[] | AlbumArtistDetailResponse>({
        ...STACK_QUERY_OPTIONS,
        queryFn: ({ signal }) =>
            isSubsonic
                ? runStackRequest(signal, () =>
                      api.controller.getAlbumArtistDetail({
                          apiClientProps: { serverId: server.id, signal },
                          query: { id: artistId },
                      }),
                  )
                : fetchStackAlbums({ artistId, maxAlbums, server, signal, sortBy, sortOrder }),
        queryKey: isSubsonic
            ? queryKeys.albumArtists.detail(server.id, { id: artistId })
            : queryKeys.albums.artistStack(server.id, {
                  artistIds: [artistId],
                  limit: maxAlbums,
                  musicFolderId: server.musicFolderId,
                  sortBy,
                  sortOrder,
                  startIndex: 0,
              }),
    });
};

/** Undefined while loading, empty for the artist image, otherwise front cover first. */
export function useArtistAlbumStack(options: StackOptions): Album[] | undefined {
    const { albums, artist, failedAlbums, maxAlbums, preferArtistCover, server, sortOrder } =
        options;
    const sortBy = STACK_SORTS[options.sortBy];
    const client = useQueryClient();
    const prefer =
        preferArtistCover &&
        artist.hasCoverArt !== false &&
        Boolean(artist.imageId || artist.imageUrl);
    const empty = server.type === ServerType.SUBSONIC && artist.albumCount === 0 && !albums;
    const legacy =
        server.type === ServerType.NAVIDROME &&
        !hasFeature(server, ServerFeature.ARTWORK_METADATA) &&
        !(prefer && (artist.hasCoverArt || artist.imageUrl));
    const baseline = legacy ? [timestampQuery(server, null)] : [];
    const [placeholder] = useQueries({ queries: baseline });
    const artistCheck =
        prefer && placeholder?.data && artist.imageId
            ? [timestampQuery(server, artist.imageId)]
            : [];
    const [portrait] = useQueries({ queries: artistCheck });
    const showArtist = prefer && (!placeholder?.data || portrait?.data !== placeholder.data);
    const lookups = !albums && !empty && !showArtist ? [stackQuery(options, sortBy)] : [];
    const [lookup] = useQueries({ queries: lookups });
    const data = lookup?.data;
    const candidates = useMemo(() => {
        if (showArtist || empty) {
            return [];
        }
        if (Array.isArray(data)) {
            return data;
        }
        const discography = albums ?? data?.albums;
        if (!discography) {
            return [];
        }
        if (albums && sortBy === AlbumListSort.RELEASE_DATE && sortOrder === SortOrder.DESC) {
            return albums;
        }
        return sortAlbumList(discography, sortBy, sortOrder);
    }, [albums, data, empty, showArtist, sortBy, sortOrder]);

    // Observe only enough legacy probes to fill the stack. A cached miss frees the next slot.
    const checks: UseQueryOptions<null | string>[] = [];
    const covers: Album[] = [];
    const limit = placeholder?.data
        ? Math.min(candidates.length, MAX_CANDIDATES)
        : candidates.length;
    let attempts = 0;
    for (let index = 0; index < limit && attempts < MAX_CANDIDATES; index++) {
        const album = candidates[index];
        if (album.hasCoverArt === false || (!album.imageId && !album.imageUrl)) {
            continue;
        }
        attempts++;
        if (failedAlbums.includes(album.id)) {
            continue;
        }
        if (placeholder?.data && album.imageId && album.hasCoverArt === undefined) {
            const probe = timestampQuery(server, album.imageId);
            checks.push(probe);
            if (client.getQueryData(probe.queryKey) === placeholder.data) {
                continue;
            }
        }
        covers.push(album);
        if (covers.length === maxAlbums) {
            break;
        }
    }
    const validation = useQueries({ queries: checks });
    if (
        placeholder?.isPending ||
        portrait?.isPending ||
        lookup?.isPending ||
        validation.some((check) => check.isPending)
    ) {
        return undefined;
    }
    return covers;
}
