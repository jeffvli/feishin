import { Suspense, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import styles from './home-route.module.css';

import { useGridCarouselContainerQuery } from '/@/renderer/components/grid-carousel/grid-carousel-v2';
import { NativeScrollArea } from '/@/renderer/components/native-scroll-area/native-scroll-area';
import { AlbumInfiniteCarousel } from '/@/renderer/features/albums/components/album-infinite-carousel';
import { AlbumInfiniteFeatureCarousel } from '/@/renderer/features/home/components/album-infinite-feature-carousel';
import { AlbumInfiniteSingleFeatureCarousel } from '/@/renderer/features/home/components/album-infinite-single-feature-carousel';
import { FeaturedGenres } from '/@/renderer/features/home/components/featured-genres';
import { PlaylistInfiniteCarousel } from '/@/renderer/features/home/components/playlist-infinite-carousel';
import { AnimatedPage } from '/@/renderer/features/shared/components/animated-page';
import { LibraryContainer } from '/@/renderer/features/shared/components/library-container';
import { PageErrorBoundary } from '/@/renderer/features/shared/components/page-error-boundary';
import { FILTER_KEYS } from '/@/renderer/features/shared/utils';
import { SongInfiniteCarousel } from '/@/renderer/features/songs/components/song-infinite-carousel';
import { AppRoute } from '/@/renderer/router/routes';
import {
    HomeFeatureStyle,
    HomeItem,
    useCurrentServer,
    useHomeFeature,
    useHomeFeatureStyle,
    useHomeItems,
} from '/@/renderer/store';
import { Button } from '/@/shared/components/button/button';
import { Icon } from '/@/shared/components/icon/icon';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { Stack } from '/@/shared/components/stack/stack';
import { TextTitle } from '/@/shared/components/text-title/text-title';
import { Text } from '/@/shared/components/text/text';
import {
    AlbumListSort,
    LibraryItem,
    ServerType,
    SongListSort,
    SortOrder,
} from '/@/shared/types/domain-types';

const buildSortedLink = (pathname: string, sortBy: string, sortOrder: SortOrder) => ({
    pathname,
    search: `?${FILTER_KEYS.SHARED.SORT_BY}=${encodeURIComponent(sortBy)}&${FILTER_KEYS.SHARED.SORT_ORDER}=${encodeURIComponent(sortOrder)}`,
});

const ListenAgainEmptyState = ({ title }: { title: string }) => {
    const { t } = useTranslation();

    return (
        <div className={styles.emptySection}>
            <TextTitle fw={700} isNoSelect order={3}>
                {title}
            </TextTitle>
            <div className={styles.emptyCard}>
                <div className={styles.emptyCopy}>
                    <div className={styles.emptyIcon}>
                        <Icon icon="lastPlayed" size="lg" />
                    </div>
                    <Text isMuted size="sm">
                        {t('page.home.listenAgainEmpty')}
                    </Text>
                </div>
                <Button component={Link} radius="xl" to={AppRoute.LIBRARY_ALBUMS} variant="default">
                    {t('page.home.exploreLibrary')}
                </Button>
            </div>
        </div>
    );
};

const HomeRoute = () => {
    const { t } = useTranslation();
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const server = useCurrentServer();
    const homeFeature = useHomeFeature();
    const homeFeatureStyle = useHomeFeatureStyle();
    const homeItems = useHomeItems();
    const containerQuery = useGridCarouselContainerQuery();

    const isJellyfin = server?.type === ServerType.JELLYFIN;

    const carousels = {
        [HomeItem.MOST_PLAYED]: {
            enableRefresh: true,
            itemType: isJellyfin ? LibraryItem.SONG : LibraryItem.ALBUM,
            sortBy: isJellyfin ? SongListSort.PLAY_COUNT : AlbumListSort.PLAY_COUNT,
            sortOrder: SortOrder.DESC,
            title: t('page.home.mostPlayed'),
            viewAllTo: buildSortedLink(
                isJellyfin ? AppRoute.LIBRARY_SONGS : AppRoute.LIBRARY_ALBUMS,
                isJellyfin ? SongListSort.PLAY_COUNT : AlbumListSort.PLAY_COUNT,
                SortOrder.DESC,
            ),
        },
        [HomeItem.PLAYLISTS]: {
            enableRefresh: true,
            title: t('page.home.playlists'),
            viewAllTo: AppRoute.PLAYLISTS,
        },
        [HomeItem.RANDOM]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RANDOM,
            sortOrder: SortOrder.ASC,
            title: t('page.home.explore'),
            viewAllTo: buildSortedLink(
                AppRoute.LIBRARY_ALBUMS,
                AlbumListSort.RANDOM,
                SortOrder.ASC,
            ),
        },
        [HomeItem.RECENTLY_ADDED]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RECENTLY_ADDED,
            sortOrder: SortOrder.DESC,
            title: t('page.home.newlyAdded'),
            viewAllTo: buildSortedLink(
                AppRoute.LIBRARY_ALBUMS,
                AlbumListSort.RECENTLY_ADDED,
                SortOrder.DESC,
            ),
        },
        [HomeItem.RECENTLY_PLAYED]: {
            enableRefresh: true,
            itemType: isJellyfin ? LibraryItem.SONG : LibraryItem.ALBUM,
            sortBy: isJellyfin ? SongListSort.RECENTLY_PLAYED : AlbumListSort.RECENTLY_PLAYED,
            sortOrder: SortOrder.DESC,
            title: t('page.home.recentlyPlayed'),
            viewAllTo: buildSortedLink(
                isJellyfin ? AppRoute.LIBRARY_SONGS : AppRoute.LIBRARY_ALBUMS,
                isJellyfin ? SongListSort.RECENTLY_PLAYED : AlbumListSort.RECENTLY_PLAYED,
                SortOrder.DESC,
            ),
        },
        [HomeItem.RECENTLY_RELEASED]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RELEASE_DATE,
            sortOrder: SortOrder.DESC,
            title: t('page.home.recentlyReleased'),
            viewAllTo: buildSortedLink(
                AppRoute.LIBRARY_ALBUMS,
                AlbumListSort.RELEASE_DATE,
                SortOrder.DESC,
            ),
        },
    };

    const sortedItems = homeItems.filter((item) => !item.disabled);

    const sortedCarousel = sortedItems
        .filter((item) => item.id !== HomeItem.GENRES && item.id !== HomeItem.PLAYLISTS)
        .map((item) => ({
            ...carousels[item.id],
            uniqueId: item.id,
        }));

    return (
        <AnimatedPage>
            <NativeScrollArea noHeader ref={scrollAreaRef}>
                <LibraryContainer>
                    <Stack gap="xl" mb="4rem" pt="1.25rem" px="2rem" ref={containerQuery.ref}>
                        {homeFeature && homeFeatureStyle === HomeFeatureStyle.SINGLE && (
                            <AlbumInfiniteSingleFeatureCarousel />
                        )}
                        {homeFeature && homeFeatureStyle === HomeFeatureStyle.MULTIPLE && (
                            <AlbumInfiniteFeatureCarousel />
                        )}
                        {sortedItems.map((item) => {
                            if (item.id === HomeItem.GENRES) {
                                return <FeaturedGenres key="featured-genres" />;
                            }

                            if (item.id === HomeItem.PLAYLISTS) {
                                return (
                                    <PlaylistInfiniteCarousel
                                        containerQuery={containerQuery}
                                        enableRefresh={carousels[item.id].enableRefresh}
                                        key="home-playlists"
                                        title={t('page.home.playlists')}
                                        viewAllTo={carousels[item.id].viewAllTo}
                                    />
                                );
                            }

                            const carousel = sortedCarousel.find((c) => c.uniqueId === item.id);
                            if (!carousel) {
                                return null;
                            }

                            const emptyState =
                                item.id === HomeItem.RECENTLY_PLAYED ? (
                                    <ListenAgainEmptyState title={carousel.title} />
                                ) : undefined;

                            if (carousel.itemType === LibraryItem.ALBUM) {
                                return (
                                    <AlbumInfiniteCarousel
                                        containerQuery={containerQuery}
                                        emptyState={emptyState}
                                        enableRefresh={carousel.enableRefresh}
                                        key={`carousel-${carousel.uniqueId}`}
                                        queryKey={['home', 'album', carousel.uniqueId] as const}
                                        rowCount={1}
                                        sortBy={carousel.sortBy as AlbumListSort}
                                        sortOrder={carousel.sortOrder}
                                        title={carousel.title}
                                        viewAllTo={carousel.viewAllTo}
                                    />
                                );
                            }

                            if (carousel.itemType === LibraryItem.SONG) {
                                return (
                                    <SongInfiniteCarousel
                                        containerQuery={containerQuery}
                                        emptyState={emptyState}
                                        enableRefresh={carousel.enableRefresh}
                                        key={`carousel-${carousel.uniqueId}`}
                                        queryKey={['home', 'song', carousel.uniqueId] as const}
                                        rowCount={1}
                                        sortBy={carousel.sortBy as SongListSort}
                                        sortOrder={carousel.sortOrder}
                                        title={carousel.title}
                                        viewAllTo={carousel.viewAllTo}
                                    />
                                );
                            }

                            return null;
                        })}
                    </Stack>
                </LibraryContainer>
            </NativeScrollArea>
        </AnimatedPage>
    );
};

const HomeRouteWithBoundary = () => {
    return (
        <PageErrorBoundary>
            <Suspense fallback={<Spinner container />}>
                <HomeRoute />
            </Suspense>
        </PageErrorBoundary>
    );
};

export default HomeRouteWithBoundary;
