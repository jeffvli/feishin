import type { MouseEvent } from 'react';

import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { generatePath, Link } from 'react-router';

import styles from './single-feature-carousel.module.css';

import { useItemImageUrl } from '/@/renderer/components/item-image/item-image';
import { openBannerCustomizeModal } from '/@/renderer/features/home/components/banner-customize-modal';
import {
    useBannerArtActions,
    useBannerModalOpen,
    useBannerSelection,
} from '/@/renderer/features/home/store/banner-art.store';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import { useCreateFavorite } from '/@/renderer/features/shared/mutations/create-favorite-mutation';
import { useDeleteFavorite } from '/@/renderer/features/shared/mutations/delete-favorite-mutation';
import { AppRoute } from '/@/renderer/router/routes';
import { useCurrentServer } from '/@/renderer/store';
import { Icon } from '/@/shared/components/icon/icon';
import { Tooltip } from '/@/shared/components/tooltip/tooltip';
import { Album, LibraryItem } from '/@/shared/types/domain-types';
import { Play } from '/@/shared/types/types';

interface SingleFeatureCarouselProps {
    data: Album[] | undefined;
    onNearEnd?: () => void;
}

const MAX_DOTS = 5;

const HeroSlide = ({ album }: { album: Album }) => {
    const { t } = useTranslation();
    const server = useCurrentServer();
    const { addToQueueByFetch } = usePlayer();
    const bannerSelection = useBannerSelection(album.id);
    const { setModalOpen } = useBannerArtActions();
    const createFavoriteMutation = useCreateFavorite({});
    const deleteFavoriteMutation = useDeleteFavorite({});

    // Use the highest available resolution for the panoramic hero (default cover comes from Navidrome).
    const imageUrl = useItemImageUrl({
        id: album.imageId || undefined,
        itemType: LibraryItem.ALBUM,
        type: 'fullScreenPlayer',
    });

    const selectedBannerUrl = bannerSelection.source === 'default' ? imageUrl : bannerSelection.url;
    const bannerSource = bannerSelection.source;

    useEffect(() => {
        // Debug-only visibility for the active slide (no tokens/private data).
        if (process.env.NODE_ENV !== 'production') {
            console.debug('[CIEL carousel]', {
                albumId: album.id,
                bannerSource,
                hasCustom: bannerSelection.source === 'custom',
                hasDefault: Boolean(imageUrl),
                hasGlobal: bannerSelection.source === 'global',
                serverId: server?.id || null,
            });
        }
    }, [album.id, bannerSelection.source, bannerSource, imageUrl, server?.id]);

    const handlePlay = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (!server?.id) return;
        addToQueueByFetch(server.id, [album.id], LibraryItem.ALBUM, Play.NOW);
    };

    const handleToggleFavorite = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (!server?.id) return;
        if (album.userFavorite) {
            deleteFavoriteMutation.mutate({
                apiClientProps: { serverId: server.id },
                query: { id: [album.id], type: LibraryItem.ALBUM },
            });
        } else {
            createFavoriteMutation.mutate({
                apiClientProps: { serverId: server.id },
                query: { id: [album.id], type: LibraryItem.ALBUM },
            });
        }
    };

    const subtitleText = useMemo(() => {
        const parts = [
            album.albumArtistName || null,
            album.releaseYear ? String(album.releaseYear) : null,
        ].filter(Boolean);
        return parts.join('  •  ');
    }, [album.albumArtistName, album.releaseYear]);

    const albumDetailTo = generatePath(AppRoute.LIBRARY_ALBUMS_DETAIL, {
        albumId: album.id,
    });

    return (
        <div className={styles.slide}>
            {selectedBannerUrl ? (
                <img
                    alt={album.name}
                    className={styles.panoramicBg}
                    key={selectedBannerUrl}
                    src={selectedBannerUrl}
                />
            ) : (
                <div className={styles.atmosphericGlow} />
            )}

            <div className={styles.gradientScrim} />

            <Tooltip label={t('page.home.customizeBanner')} openDelay={250}>
                <button
                    aria-label={t('page.home.customizeBanner')}
                    className={styles.customizeButton}
                    onClick={() => {
                        setModalOpen(true);
                        openBannerCustomizeModal(album, imageUrl, () => setModalOpen(false));
                    }}
                    type="button"
                >
                    <Icon icon="uploadImage" size="sm" />
                    <span>{t('common.edit')}</span>
                </button>
            </Tooltip>

            <div className={styles.content}>
                <span className={styles.eyebrow}>{t('page.home.featuredAlbum')}</span>
                <h1 className={styles.title}>{album.name}</h1>
                {subtitleText && <p className={styles.subtitle}>{subtitleText}</p>}

                <div className={styles.actionsRow}>
                    <button className={styles.playButton} onClick={handlePlay} type="button">
                        <Icon fill="inherit" icon="mediaPlay" size="sm" />
                        <span>{t('player.play')}</span>
                    </button>

                    <Link
                        className={styles.viewAlbumLink}
                        state={{ item: album }}
                        to={albumDetailTo}
                    >
                        <Icon icon="album" size="sm" />
                        <span>{t('page.home.viewAlbum')}</span>
                    </Link>

                    <Tooltip
                        label={album.userFavorite ? t('player.unfavorite') : t('player.favorite')}
                        openDelay={250}
                    >
                        <button
                            aria-label={
                                album.userFavorite ? t('player.unfavorite') : t('player.favorite')
                            }
                            aria-pressed={Boolean(album.userFavorite)}
                            className={clsx(styles.favoriteButton, {
                                [styles.favoriteActive]: album.userFavorite,
                            })}
                            onClick={handleToggleFavorite}
                            type="button"
                        >
                            <Icon
                                fill={album.userFavorite ? 'primary' : undefined}
                                icon="favorite"
                                size="md"
                            />
                        </button>
                    </Tooltip>
                </div>
            </div>
        </div>
    );
};

export const SingleFeatureCarousel = ({ data, onNearEnd }: SingleFeatureCarouselProps) => {
    const { t } = useTranslation();
    const [currentIndex, setCurrentIndex] = useState(0);
    const wheelCooldownRef = useRef(0);
    const isModalOpen = useBannerModalOpen();

    useEffect(() => {
        if (!data || !onNearEnd) return;
        const remainingItems = data.length - currentIndex;
        if (remainingItems < 3) {
            onNearEnd();
        }
    }, [data, currentIndex, onNearEnd]);

    useEffect(() => {
        if (data && currentIndex >= data.length && data.length > 0) {
            setCurrentIndex(0);
        }
    }, [currentIndex, data]);

    const handleNext = useCallback(
        (e?: MouseEvent<HTMLButtonElement>) => {
            e?.preventDefault();
            e?.stopPropagation();
            if (!data || data.length === 0) return;
            setCurrentIndex((prev) => (prev + 1) % data.length);
        },
        [data],
    );

    const handlePrevious = useCallback(
        (e?: MouseEvent<HTMLButtonElement>) => {
            e?.preventDefault();
            e?.stopPropagation();
            if (!data || data.length === 0) return;
            setCurrentIndex((prev) => (prev - 1 + data.length) % data.length);
        },
        [data],
    );

    const handleWheel = useCallback(
        (event: React.WheelEvent<HTMLDivElement>) => {
            if (!data || data.length <= 1 || !event.shiftKey) return;
            const now = Date.now();
            if (Math.abs(event.deltaY) < 10 || now - wheelCooldownRef.current < 250) return;
            wheelCooldownRef.current = now;
            if (event.deltaY > 0) {
                handleNext();
            } else {
                handlePrevious();
            }
        },
        [data, handleNext, handlePrevious],
    );

    useEffect(() => {
        if (!data || data.length <= 1 || isModalOpen) return;

        const intervalId = window.setInterval(() => {
            setCurrentIndex((prev) => (prev + 1) % data.length);
        }, 6000);

        return () => window.clearInterval(intervalId);
    }, [currentIndex, data, isModalOpen]);

    if (!data || data.length === 0) {
        return null;
    }

    const safeIndex = Math.min(currentIndex, data.length - 1);
    const currentAlbum = data[safeIndex];
    const dotCount = Math.min(data.length, MAX_DOTS);
    const windowStart = Math.max(
        0,
        Math.min(safeIndex - Math.floor(dotCount / 2), data.length - dotCount),
    );

    return (
        <section
            aria-label={t('page.home.featuredAlbum')}
            className={styles.heroWrapper}
            onWheel={handleWheel}
        >
            <AnimatePresence initial={false} mode="wait">
                <motion.div
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    initial={{ opacity: 0 }}
                    key={`hero-${currentAlbum.id}-${safeIndex}`}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                >
                    <HeroSlide album={currentAlbum} />
                </motion.div>
            </AnimatePresence>

            {data.length > 1 && (
                <>
                    <button
                        aria-label={t('player.previous')}
                        className={styles.navArrowLeft}
                        onClick={handlePrevious}
                        type="button"
                    >
                        <Icon icon="arrowLeftS" size="lg" />
                    </button>
                    <button
                        aria-label={t('player.next')}
                        className={styles.navArrowRight}
                        onClick={handleNext}
                        type="button"
                    >
                        <Icon icon="arrowRightS" size="lg" />
                    </button>

                    <div className={styles.pagination}>
                        {Array.from({ length: dotCount }, (_, offset) => {
                            const slideIdx = windowStart + offset;
                            const isActive = slideIdx === safeIndex;
                            return (
                                <button
                                    aria-label={`${t('page.home.featuredAlbum')} ${slideIdx + 1}`}
                                    className={clsx(styles.dot, { [styles.dotActive]: isActive })}
                                    key={`dot-${slideIdx}`}
                                    onClick={() => setCurrentIndex(slideIdx)}
                                    type="button"
                                />
                            );
                        })}
                    </div>
                </>
            )}
        </section>
    );
};
