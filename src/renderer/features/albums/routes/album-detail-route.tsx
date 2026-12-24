import { useSuspenseQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';

import { useItemImageUrl } from '/@/renderer/components/item-image/item-image';
import { NativeScrollArea } from '/@/renderer/components/native-scroll-area/native-scroll-area';
import { ListContext } from '/@/renderer/context/list-context';
import { albumQueries } from '/@/renderer/features/albums/api/album-api';
import { AlbumDetailContent } from '/@/renderer/features/albums/components/album-detail-content';
import { AlbumDetailHeader } from '/@/renderer/features/albums/components/album-detail-header';
import { AnimatedPage } from '/@/renderer/features/shared/components/animated-page';
import {
    LibraryBackgroundImage,
    LibraryBackgroundOverlay,
} from '/@/renderer/features/shared/components/library-background-overlay';
import { LibraryContainer } from '/@/renderer/features/shared/components/library-container';
import { LibraryHeaderBar } from '/@/renderer/features/shared/components/library-header-bar';
import { PageErrorBoundary } from '/@/renderer/features/shared/components/page-error-boundary';
import { useFastAverageColor } from '/@/renderer/hooks';
import { useAlbumBackground, useCurrentServerId } from '/@/renderer/store';
import { LibraryItem, Song } from '/@/shared/types/domain-types';
import { ItemListKey } from '/@/shared/types/types';

const ALBUM_DETAIL_BG_FALLBACK = 'var(--theme-colors-foreground-muted)';

const AlbumDetailRoute = () => {
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLDivElement>(null);
    const { albumBackground, albumBackgroundBlur } = useAlbumBackground();

    const { albumId } = useParams() as { albumId: string };
    const serverId = useCurrentServerId();

    const detailQuery = useSuspenseQuery({
        ...albumQueries.detail({ query: { id: albumId }, serverId }),
    });

    const imageUrl =
        useItemImageUrl({
            id: detailQuery?.data?.imageId || undefined,
            itemType: LibraryItem.ALBUM,
            type: 'itemCard',
        }) || '';

    const { background: backgroundColor } = useFastAverageColor({
        id: albumId,
        src: imageUrl,
        srcLoaded: true,
    });

    const background = backgroundColor ?? ALBUM_DETAIL_BG_FALLBACK;

    const [listData, setListData] = useState<undefined | unknown[]>(undefined);

    const providerValue = useMemo(
        () => ({
            id: albumId,
            listData,
            pageKey: ItemListKey.ALBUM_DETAIL,
            setListData,
        }),
        [albumId, listData],
    );

    const displayedSongs = (listData as Song[] | undefined) ?? detailQuery.data?.songs;

    const showBlurredImage = albumBackground;

    return (
        <AnimatedPage key={`album-detail-${albumId}`}>
            <ListContext.Provider value={providerValue}>
                <NativeScrollArea
                    pageHeaderProps={{
                        backgroundColor: backgroundColor ?? ALBUM_DETAIL_BG_FALLBACK,
                        children: (
                            <LibraryHeaderBar>
                                <LibraryHeaderBar.PlayButton
                                    ids={displayedSongs !== undefined ? undefined : [albumId]}
                                    itemType={LibraryItem.ALBUM}
                                    songs={
                                        displayedSongs !== undefined && displayedSongs.length > 0
                                            ? displayedSongs
                                            : undefined
                                    }
                                    variant="default"
                                />
                                <LibraryHeaderBar.Title>
                                    {detailQuery.data.name}
                                </LibraryHeaderBar.Title>
                            </LibraryHeaderBar>
                        ),
                        offset: 200,
                        target: headerRef,
                    }}
                    ref={scrollAreaRef}
                >
                    {showBlurredImage ? (
                        <LibraryBackgroundImage
                            blur={albumBackgroundBlur}
                            headerRef={headerRef}
                            imageUrl={imageUrl}
                        />
                    ) : (
                        <LibraryBackgroundOverlay
                            backgroundColor={background}
                            headerRef={headerRef}
                        />
                    )}
                    <LibraryContainer>
                        <AlbumDetailHeader ref={headerRef as React.Ref<HTMLDivElement>} />
                        <AlbumDetailContent />
                    </LibraryContainer>
                </NativeScrollArea>
            </ListContext.Provider>
        </AnimatedPage>
    );
};

const AlbumDetailRouteWithBoundary = () => {
    const { albumId } = useParams() as { albumId: string };

    return (
        <PageErrorBoundary>
            <AlbumDetailRoute key={albumId} />
        </PageErrorBoundary>
    );
};

export default AlbumDetailRouteWithBoundary;
