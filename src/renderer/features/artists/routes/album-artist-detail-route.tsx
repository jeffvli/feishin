import {
    useSuspenseQueries,
    useSuspenseQuery,
    UseSuspenseQueryResult,
} from '@tanstack/react-query';
import { Suspense, useRef } from 'react';
import { useParams } from 'react-router';

import { useItemImageUrl } from '/@/renderer/components/item-image/item-image';
import { NativeScrollArea } from '/@/renderer/components/native-scroll-area/native-scroll-area';
import { useNativeScrollPersist } from '/@/renderer/components/native-scroll-area/use-native-scroll-persist';
import { albumQueries } from '/@/renderer/features/albums/api/album-api';
import { artistsQueries } from '/@/renderer/features/artists/api/artists-api';
import { AlbumArtistDetailContent } from '/@/renderer/features/artists/components/album-artist-detail-content';
import { AlbumArtistDetailHeader } from '/@/renderer/features/artists/components/album-artist-detail-header';
import { AnimatedPage } from '/@/renderer/features/shared/components/animated-page';
import {
    LibraryBackgroundImage,
    LibraryBackgroundOverlay,
} from '/@/renderer/features/shared/components/library-background-overlay';
import { LibraryContainer } from '/@/renderer/features/shared/components/library-container';
import { LibraryHeaderBar } from '/@/renderer/features/shared/components/library-header-bar';
import { PageErrorBoundary } from '/@/renderer/features/shared/components/page-error-boundary';
import { useFastAverageColor } from '/@/renderer/hooks';
import { useArtistBackground, useCurrentServer } from '/@/renderer/store';
import { sortAlbumList } from '/@/shared/api/utils';
import { Spinner } from '/@/shared/components/spinner/spinner';
import {
    AlbumArtistDetailResponse,
    AlbumListResponse,
    AlbumListSort,
    LibraryItem,
    ServerType,
    SortOrder,
} from '/@/shared/types/domain-types';

interface ArtistRouteProps {
    routeId: string;
    serverId: string;
}

const selectArtistAlbums = (artist: AlbumArtistDetailResponse): AlbumListResponse => {
    const albums = artist?.albums ?? [];
    return {
        items: sortAlbumList(albums, AlbumListSort.RELEASE_DATE, SortOrder.DESC),
        startIndex: 0,
        totalRecordCount: albums.length,
    };
};

const SubsonicArtistDetail = ({ routeId, serverId }: ArtistRouteProps) => {
    const detail = artistsQueries.albumArtistDetail({ query: { id: routeId }, serverId });
    const detailQuery = useSuspenseQuery(detail);
    const albumsQuery = useSuspenseQuery({ ...detail, select: selectArtistAlbums });

    return (
        <AlbumArtistDetailRouteContent
            albumsQuery={albumsQuery}
            detailQuery={detailQuery}
            routeId={routeId}
        />
    );
};

const ArtistDetail = ({ routeId, serverId }: ArtistRouteProps) => {
    const [detailQuery, albumsQuery] = useSuspenseQueries({
        queries: [
            artistsQueries.albumArtistDetail({ query: { id: routeId }, serverId }),
            albumQueries.list({
                query: {
                    artistIds: [routeId],
                    limit: -1,
                    sortBy: AlbumListSort.RELEASE_DATE,
                    sortOrder: SortOrder.DESC,
                    startIndex: 0,
                },
                serverId,
            }),
        ],
    });

    return (
        <AlbumArtistDetailRouteContent
            albumsQuery={albumsQuery}
            detailQuery={detailQuery}
            routeId={routeId}
        />
    );
};

const AlbumArtistDetailRouteContent = ({
    albumsQuery,
    detailQuery,
    routeId,
}: {
    albumsQuery: UseSuspenseQueryResult<AlbumListResponse, Error>;
    detailQuery: UseSuspenseQueryResult<AlbumArtistDetailResponse, Error>;
    routeId: string;
}) => {
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLDivElement>(null);
    const { artistBackground, artistBackgroundBlur } = useArtistBackground();

    useNativeScrollPersist({ enabled: true, scrollRef: scrollAreaRef });

    const imageUrl = useItemImageUrl({
        id: detailQuery.data?.imageId || undefined,
        imageUrl: detailQuery.data?.imageUrl,
        itemType: LibraryItem.ALBUM_ARTIST,
        type: 'header',
    });

    const libraryBackgroundImageUrl = useItemImageUrl({
        id: detailQuery.data?.imageId || undefined,
        imageUrl: detailQuery.data?.imageUrl,
        itemType: LibraryItem.ALBUM_ARTIST,
        type: 'itemCard',
    });

    const dominantColor = detailQuery.data?.dominantColor;
    const { background } = useFastAverageColor({
        id: routeId,
        src: imageUrl,
        srcLoaded: !dominantColor,
    });
    const backgroundColor = dominantColor || background;

    return (
        <AnimatedPage key={`album-artist-detail-${routeId}`}>
            <NativeScrollArea
                pageHeaderProps={{
                    backgroundColor: backgroundColor || undefined,
                    children: (
                        <LibraryHeaderBar>
                            <LibraryHeaderBar.PlayButton
                                ids={[routeId]}
                                itemType={LibraryItem.ALBUM_ARTIST}
                                variant="default"
                            />
                            <LibraryHeaderBar.Title>
                                {detailQuery.data?.name}
                            </LibraryHeaderBar.Title>
                        </LibraryHeaderBar>
                    ),
                    offset: 200,
                    target: headerRef,
                }}
                ref={scrollAreaRef}
            >
                {artistBackground ? (
                    <LibraryBackgroundImage
                        blur={artistBackgroundBlur}
                        headerRef={headerRef}
                        imageUrl={libraryBackgroundImageUrl || ''}
                    />
                ) : (
                    <LibraryBackgroundOverlay
                        backgroundColor={backgroundColor}
                        headerRef={headerRef}
                    />
                )}
                <LibraryContainer>
                    <AlbumArtistDetailHeader
                        albumsQuery={albumsQuery}
                        detailQuery={detailQuery}
                        ref={headerRef as React.Ref<HTMLDivElement>}
                    />
                    <AlbumArtistDetailContent albumsQuery={albumsQuery} detailQuery={detailQuery} />
                </LibraryContainer>
            </NativeScrollArea>
        </AnimatedPage>
    );
};

const AlbumArtistDetailRoute = () => {
    const { albumArtistId, artistId } = useParams() as {
        albumArtistId?: string;
        artistId?: string;
    };
    const routeId = (artistId || albumArtistId) as string;
    const server = useCurrentServer();
    const Detail = server.type === ServerType.SUBSONIC ? SubsonicArtistDetail : ArtistDetail;

    return (
        <Suspense fallback={<Spinner container />} key={`album-artist-detail-suspense-${routeId}`}>
            <Detail routeId={routeId} serverId={server.id} />
        </Suspense>
    );
};

const AlbumArtistDetailRouteWithBoundary = () => {
    return (
        <PageErrorBoundary>
            <AlbumArtistDetailRoute />
        </PageErrorBoundary>
    );
};

export default AlbumArtistDetailRouteWithBoundary;
