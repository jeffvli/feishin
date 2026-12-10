import clsx from 'clsx';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import React, { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { generatePath, Link } from 'react-router';

import styles from './mobile-playerbar.module.css';

import { getArtistNamesString, ItemImage } from '/@/renderer/components/item-image/item-image';
import { ContextMenuController } from '/@/renderer/features/context-menu/context-menu-controller';
import { MainPlayButton, PlayerButton } from '/@/renderer/features/player/components/player-button';
import { RadioMetadataDisplay } from '/@/renderer/features/player/components/radio-metadata-display';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import {
    useIsRadioActive,
    useRadioPlayer,
} from '/@/renderer/features/radio/hooks/use-radio-player';
import { AppRoute } from '/@/renderer/router/routes';
import {
    useFullScreenPlayerStore,
    useFullScreenPlayerStoreActions,
    usePlayerSong,
    usePlayerStatus,
    useSetFullScreenPlayerStore,
} from '/@/renderer/store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { Separator } from '/@/shared/components/separator/separator';
import { Text } from '/@/shared/components/text/text';
import { Tooltip } from '/@/shared/components/tooltip/tooltip';
import { PlaybackSelectors } from '/@/shared/constants/playback-selectors';
import { LibraryItem } from '/@/shared/types/domain-types';
import { PlayerStatus } from '/@/shared/types/types';

export const MobilePlayerbar = () => {
    const { t } = useTranslation();
    const { expanded: isFullScreenPlayerExpanded } = useFullScreenPlayerStore();
    const setFullScreenPlayerStore = useSetFullScreenPlayerStore();
    const { setStore } = useFullScreenPlayerStoreActions();
    const currentSong = usePlayerSong();
    const { currentStationArt } = useRadioPlayer();
    const status = usePlayerStatus();
    const { mediaNext, mediaPrevious, mediaTogglePlayPause } = usePlayer();
    const title = currentSong?.name;
    const artists = currentSong?.artists;
    const isRadioActive = useIsRadioActive();
    const isSongDefined = Boolean(currentSong?.id);
    const isRadioMode = isRadioActive;

    const handleToggleFullScreenPlayer = (e?: KeyboardEvent | MouseEvent<HTMLDivElement>) => {
        e?.stopPropagation();
        // Set active tab to player when opening fullscreen player
        setStore({ activeTab: 'player' });
        setFullScreenPlayerStore({ expanded: !isFullScreenPlayerExpanded });
    };

    const handleToggleContextMenu = (e: MouseEvent<HTMLButtonElement | HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();

        if (!currentSong) {
            return;
        }

        ContextMenuController.call({
            cmd: { items: [currentSong], type: LibraryItem.SONG },
            event: e as MouseEvent<HTMLDivElement>,
        });
    };

    const stopPropagation = (e?: MouseEvent) => e?.stopPropagation();

    return (
        <div className={clsx(styles.container, PlaybackSelectors.mediaPlayer)}>
            <div className={styles.contentWrapper}>
                <LayoutGroup>
                    <AnimatePresence initial={false} mode="popLayout">
                        {currentSong?.id && (
                            <div className={styles.imageWrapper}>
                                <motion.div
                                    animate={{ opacity: 1, scale: 1 }}
                                    className={styles.image}
                                    exit={{ opacity: 0 }}
                                    initial={{ opacity: 0 }}
                                    key="mobile-playerbar-image"
                                    onClick={handleToggleFullScreenPlayer}
                                    onContextMenu={handleToggleContextMenu}
                                    role="button"
                                    transition={{ duration: 0.2, ease: 'easeIn' }}
                                >
                                    <Tooltip
                                        label={t('player.toggleFullscreenPlayer')}
                                        openDelay={0}
                                    >
                                        <ItemImage
                                            albumName={isRadioActive ? null : currentSong.album}
                                            artistName={
                                                isRadioActive
                                                    ? null
                                                    : getArtistNamesString(currentSong)
                                            }
                                            blurHash={isRadioActive ? null : currentSong.blurHash}
                                            className={clsx(
                                                styles.playerbarImage,
                                                PlaybackSelectors.playerCoverArt,
                                            )}
                                            enableDebounce={false}
                                            enableViewport={false}
                                            explicitStatus={
                                                isRadioActive
                                                    ? undefined
                                                    : currentSong.explicitStatus
                                            }
                                            fetchPriority="high"
                                            id={
                                                isRadioActive
                                                    ? currentStationArt?.imageId
                                                    : currentSong.imageId
                                            }
                                            itemName={isRadioActive ? null : currentSong.name}
                                            itemType={LibraryItem.SONG}
                                            thumbHash={isRadioActive ? null : currentSong.thumbHash}
                                            type="table"
                                        />
                                    </Tooltip>
                                </motion.div>
                            </div>
                        )}
                    </AnimatePresence>
                    <motion.div className={styles.metadataStack} layout="position">
                        {isRadioMode ? (
                            <RadioMetadataDisplay
                                onStopPropagation={stopPropagation}
                                onToggleContextMenu={handleToggleContextMenu}
                            />
                        ) : (
                            <>
                                <div className={styles.lineItem} onClick={stopPropagation}>
                                    <Group align="center" gap="xs" wrap="nowrap">
                                        <Text
                                            className={PlaybackSelectors.songTitle}
                                            component={Link}
                                            fw={500}
                                            isLink
                                            onClick={handleToggleFullScreenPlayer}
                                            onContextMenu={handleToggleContextMenu}
                                            overflow="hidden"
                                            size="sm"
                                            to={AppRoute.NOW_PLAYING}
                                            truncate
                                        >
                                            {title || '—'}
                                        </Text>
                                        {isSongDefined && (
                                            <ActionIcon
                                                icon="ellipsisVertical"
                                                onClick={handleToggleContextMenu}
                                                size="xs"
                                                styles={{
                                                    root: {
                                                        '--ai-size-xs': '1.15rem',
                                                    },
                                                }}
                                                variant="subtle"
                                            />
                                        )}
                                    </Group>
                                </div>
                                <div
                                    className={clsx(
                                        styles.lineItem,
                                        styles.secondary,
                                        PlaybackSelectors.songArtist,
                                    )}
                                    onClick={stopPropagation}
                                >
                                    {artists?.map((artist, index) => (
                                        <React.Fragment key={`bar-${artist.id}`}>
                                            {index > 0 && <Separator />}
                                            <Text
                                                component={artist.id ? Link : undefined}
                                                fw={500}
                                                isLink={artist.id !== ''}
                                                onClick={handleToggleFullScreenPlayer}
                                                overflow="hidden"
                                                size="xs"
                                                to={
                                                    artist.id
                                                        ? generatePath(
                                                              AppRoute.LIBRARY_ALBUM_ARTISTS_DETAIL,
                                                              {
                                                                  albumArtistId: artist.id,
                                                              },
                                                          )
                                                        : undefined
                                                }
                                            >
                                                {artist.name || '—'}
                                            </Text>
                                        </React.Fragment>
                                    ))}
                                </div>
                                <div
                                    className={clsx(
                                        styles.lineItem,
                                        styles.secondary,
                                        PlaybackSelectors.songAlbum,
                                    )}
                                    onClick={stopPropagation}
                                >
                                    <Text
                                        component={Link}
                                        fw={500}
                                        isLink
                                        onClick={handleToggleFullScreenPlayer}
                                        overflow="hidden"
                                        size="xs"
                                        to={
                                            currentSong?.albumId
                                                ? generatePath(AppRoute.LIBRARY_ALBUMS_DETAIL, {
                                                      albumId: currentSong.albumId,
                                                  })
                                                : ''
                                        }
                                    >
                                        {currentSong?.album || '—'}
                                    </Text>
                                </div>
                            </>
                        )}
                    </motion.div>
                </LayoutGroup>
            </div>
            <div className={styles.controlsWrapper}>
                <PlayerButton
                    icon={<Icon fill="default" icon="mediaPrevious" size="md" />}
                    onClick={(e) => {
                        e.stopPropagation();
                        mediaPrevious(e.altKey);
                    }}
                    tooltip={{
                        label: t('player.previous'),
                        openDelay: 0,
                    }}
                    variant="tertiary"
                />
                <MainPlayButton
                    disabled={currentSong?.id === undefined}
                    isPaused={status !== PlayerStatus.PLAYING}
                    onClick={(e) => {
                        e.stopPropagation();
                        mediaTogglePlayPause();
                    }}
                />
                <PlayerButton
                    icon={<Icon fill="default" icon="mediaNext" size="md" />}
                    onClick={(e) => {
                        e.stopPropagation();
                        mediaNext(e.altKey);
                    }}
                    tooltip={{
                        label: t('player.next'),
                        openDelay: 0,
                    }}
                    variant="tertiary"
                />
            </div>
        </div>
    );
};
