import type { SetActivity } from '@xhayper/discord-rpc';

import isElectron from 'is-electron';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '/@/renderer/api';
import { getItemImageRequest, useItemImageUrl } from '/@/renderer/components/item-image/item-image';
import { usePlayerEvents } from '/@/renderer/features/player/audio-player/hooks/use-player-events';
import {
    useIsRadioActive,
    useRadioPlayer,
} from '/@/renderer/features/radio/hooks/use-radio-player';
import {
    DiscordDisplayType,
    DiscordLinkType,
    useAppStore,
    useDiscordSettings,
    useLastfmApiKey,
    usePlayerSong,
    usePlayerStore,
    useSettingsStore,
    useTimestampStoreBase,
} from '/@/renderer/store';
import { sentenceCase } from '/@/renderer/utils';
import { logger } from '/@/renderer/utils/logger';
import { useDebouncedCallback } from '/@/shared/hooks/use-debounced-callback';
import { LibraryItem, QueueSong, ServerType } from '/@/shared/types/domain-types';
import { PlayerStatus } from '/@/shared/types/types';

const discordRpc = isElectron() ? window.api.discordRpc : null;

const DiscordStatusDisplayType = {
    DETAILS: 2,
    NAME: 0,
    STATE: 1,
} as const;

type ActivityState = [QueueSong | undefined, number, PlayerStatus];
type ActivityTrigger = 'initial' | 'interval' | 'seek' | 'status_change' | 'track_change';

const MAX_FIELD_LENGTH = 127;
const MAX_URL_LENGTH = 256;
const LOCAL_COVER_SIZE = 512;
const LOCAL_COVER_FETCH_TIMEOUT_MS = 8000;
const MAX_COVER_UPLOAD_BYTES = 10 * 1024 * 1024;
const LASTFM_PLACEHOLDER_ID = '2a96cbd8b46e442fc41c2b86b821562f';

const isPublicHttpUrl = (rawUrl: string): boolean => {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return false;
        }
        const host = parsed.hostname.toLowerCase();
        if (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '::1' ||
            host.endsWith('.local') ||
            host.endsWith('.lan') ||
            host.endsWith('.home') ||
            host.endsWith('.internal') ||
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host)
        ) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
};

const truncate = (field: string) =>
    field.length <= MAX_FIELD_LENGTH ? field : field.substring(0, MAX_FIELD_LENGTH - 1) + '…';

const resolveUploadedServerCover = async (song: QueueSong): Promise<string | undefined> => {
    if (!discordRpc) {
        return undefined;
    }

    const imageRequest =
        getItemImageRequest({
            id: song.imageId || undefined,
            imageUrl: song.imageUrl,
            itemType: LibraryItem.SONG,
            serverId: song._serverId,
            size: LOCAL_COVER_SIZE,
        }) ||
        (song.albumId
            ? getItemImageRequest({
                  id: song.albumId,
                  itemType: LibraryItem.ALBUM,
                  serverId: song._serverId,
                  size: LOCAL_COVER_SIZE,
              })
            : undefined);

    if (!imageRequest) {
        return undefined;
    }

    try {
        const cachedUrl = await discordRpc.getCachedImage(imageRequest.cacheKey);
        if (cachedUrl) {
            return cachedUrl;
        }

        const response = await fetch(imageRequest.url, {
            credentials: imageRequest.credentials,
            headers: imageRequest.headers,
            signal: AbortSignal.timeout(LOCAL_COVER_FETCH_TIMEOUT_MS),
        });

        if (!response.ok) {
            logger.warn('Failed to fetch server cover art for Discord RPC', {
                status: response.status,
            });
            return undefined;
        }

        const contentType = response.headers.get('content-type') || undefined;
        if (contentType && !contentType.toLowerCase().startsWith('image/')) {
            return undefined;
        }

        const buffer = await response.arrayBuffer();
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_COVER_UPLOAD_BYTES) {
            return undefined;
        }

        const uploadedUrl = await discordRpc.uploadImage({
            bytes: new Uint8Array(buffer),
            cacheKey: imageRequest.cacheKey,
            mimeType: contentType,
        });

        return uploadedUrl || undefined;
    } catch (error) {
        logger.warn('Failed to upload local album art for Discord RPC', {
            error: error instanceof Error ? error.message : String(error),
        });
        return undefined;
    }
};

export const useDiscordRpc = () => {
    const discordSettings = useDiscordSettings();
    const lastfmApiKey = useLastfmApiKey();
    const privateMode = useAppStore((state) => state.privateMode);
    const [lastUniqueId, setlastUniqueId] = useState('');

    const isRadioActive = useIsRadioActive();
    const { metadata: radioMetadata, stationName } = useRadioPlayer();

    const currentSong = usePlayerSong();
    const imageUrl = useItemImageUrl({
        id: currentSong?.imageId || undefined,
        imageUrl: currentSong?.imageUrl,
        itemType: LibraryItem.SONG,
        type: 'table',
        useRemoteUrl: true,
    });

    const imageUrlRef = useRef<null | string | undefined>(imageUrl);
    const previousEnabledRef = useRef<boolean>(discordSettings.enabled);
    const intervalRef = useRef<NodeJS.Timeout | null>(null);
    const discordEnabledRef = useRef<boolean>(discordSettings.enabled);
    const privateModeRef = useRef<boolean>(privateMode);
    const activityRequestIdRef = useRef<number>(0);
    const lastLoggedCoverRef = useRef<string>('');

    useEffect(() => {
        imageUrlRef.current = imageUrl;
    }, [imageUrl]);

    useEffect(() => {
        discordEnabledRef.current = discordSettings.enabled;
    }, [discordSettings.enabled]);

    useEffect(() => {
        privateModeRef.current = privateMode;
    }, [privateMode]);

    // If the component is unmounted while RPC is enabled, quit RPC
    useEffect(() => {
        return () => {
            if (previousEnabledRef.current) {
                discordRpc?.quit();
            }
        };
    }, []);

    const setActivity = useCallback(
        async (current: ActivityState, trigger: ActivityTrigger) => {
            const requestId = ++activityRequestIdRef.current;
            const song = current[0];
            const trackChanged = song ? lastUniqueId !== song._uniqueId : false;

            const hasTrackOrRadio = Boolean(current[0]) || isRadioActive;

            if (
                !hasTrackOrRadio || // No track and not playing radio
                current[2] === PlayerStatus.STOPPED || // Stopped (stop button or queue end)
                (current[2] === PlayerStatus.PAUSED && !discordSettings.showPaused) // Paused with show paused setting disabled
            ) {
                let reason: string;
                if (!hasTrackOrRadio) {
                    reason = current[0] ? 'no_track' : 'no_track_or_radio';
                } else if (current[2] === PlayerStatus.STOPPED) {
                    reason = 'stopped';
                } else {
                    reason = 'paused_with_show_paused_disabled';
                }

                logger.debug('Activity was cleared for Discord RPC', {
                    reason,
                    status: current[2],
                    trigger,
                });
                return discordRpc?.clearActivity();
            }

            if (isRadioActive) {
                const title = radioMetadata?.title || stationName || 'Radio';
                const artist = radioMetadata?.artist || stationName || '';

                const statusDisplayMap = {
                    [DiscordDisplayType.ARTIST_NAME]: DiscordStatusDisplayType.STATE,
                    [DiscordDisplayType.FEISHIN]: DiscordStatusDisplayType.NAME,
                    [DiscordDisplayType.SONG_NAME]: DiscordStatusDisplayType.DETAILS,
                };

                const activity: SetActivity = {
                    details: truncate(title),
                    instance: false,
                    largeImageKey: 'icon',
                    largeImageText: truncate(stationName || 'Radio'),
                    smallImageKey:
                        current[2] === PlayerStatus.PLAYING
                            ? discordSettings.showStateIcon
                                ? 'playing'
                                : undefined
                            : 'paused',
                    smallImageText:
                        current[2] === PlayerStatus.PLAYING
                            ? discordSettings.showStateIcon
                                ? sentenceCase(current[2])
                                : undefined
                            : sentenceCase(current[2]),
                    state: truncate(artist),
                    statusDisplayType: statusDisplayMap[discordSettings.displayType],
                    type: discordSettings.showAsListening ? 2 : 0,
                };

                const isConnected = await discordRpc?.isConnected();
                if (!isConnected) {
                    logger.info('Discord RPC was initialized', {
                        clientId: discordSettings.clientId,
                    });
                    previousEnabledRef.current = true;
                    await discordRpc?.initialize(discordSettings.clientId);
                }

                logger.debug('Activity was set for Discord RPC', {
                    currentStatus: current[2],
                    reason: 'radio',
                    showAsListening: discordSettings.showAsListening,
                    stationName: stationName || 'Radio',
                    title,
                    trigger,
                });
                discordRpc?.setActivity(activity);
                return;
            }

            if (!song) {
                return;
            }

            if (trackChanged) {
                logger.debug('Track was changed for Discord RPC', {
                    artistName: song.artists?.[0]?.name,
                    songId: song._uniqueId,
                    songName: song.name,
                });
                setlastUniqueId(song._uniqueId);
            }

            const reason = trigger;
            const start = Math.round(Date.now() - current[1] * 1000);
            const end = Math.round(start + song.duration);

            const artists = song?.artists.map((artist) => artist.name).join(', ');

            const statusDisplayMap = {
                [DiscordDisplayType.ARTIST_NAME]: DiscordStatusDisplayType.STATE,
                [DiscordDisplayType.FEISHIN]: DiscordStatusDisplayType.NAME,
                [DiscordDisplayType.SONG_NAME]: DiscordStatusDisplayType.DETAILS,
            };

            const activity: SetActivity = {
                details: truncate((song?.name && song.name.padEnd(2, ' ')) || 'Idle'),
                instance: false,
                largeImageKey: undefined,
                largeImageText: truncate(
                    (song?.album && song.album.padEnd(2, ' ')) || 'Unknown album',
                ),
                smallImageKey: undefined,
                smallImageText: undefined,
                state: truncate((artists && artists.padEnd(2, ' ')) || 'Unknown artist'),
                statusDisplayType: statusDisplayMap[discordSettings.displayType],
                // I would love to use the actual type as opposed to hardcoding to 2,
                // but manually installing the discord-types package appears to break things
                type: discordSettings.showAsListening ? 2 : 0,
            };

            if (
                (discordSettings.linkType == DiscordLinkType.LAST_FM ||
                    discordSettings.linkType == DiscordLinkType.MBZ_LAST_FM) &&
                song.artistName
            ) {
                activity.stateUrl =
                    'https://www.last.fm/music/' + encodeURIComponent(song.artists[0].name);

                const albumUrl =
                    'https://www.last.fm/music/' +
                    encodeURIComponent(song.albumArtists[0].name) +
                    '/' +
                    encodeURIComponent(song.album || '_');
                const detailsUrl = albumUrl + '/' + encodeURIComponent(song.name);

                // The details URL has a max length, only set it if it doesn't exceed it
                if (albumUrl.length <= MAX_URL_LENGTH) {
                    activity.largeImageUrl = albumUrl;
                }

                if (detailsUrl.length <= MAX_URL_LENGTH) {
                    activity.detailsUrl = detailsUrl;
                }
            }

            if (
                discordSettings.linkType == DiscordLinkType.MBZ ||
                discordSettings.linkType == DiscordLinkType.MBZ_LAST_FM
            ) {
                if (song?.mbzTrackId) {
                    activity.detailsUrl = 'https://musicbrainz.org/track/' + song.mbzTrackId;
                } else if (song?.mbzRecordingId) {
                    activity.detailsUrl =
                        'https://musicbrainz.org/recording/' + song.mbzRecordingId;
                }

                if (song.mbzAlbumId) {
                    activity.largeImageUrl = 'https://musicbrainz.org/release/' + song.mbzAlbumId;
                }
            }

            if (current[2] === PlayerStatus.PLAYING) {
                if (start && end) {
                    activity.startTimestamp = start;
                    activity.endTimestamp = end;
                }

                if (discordSettings.showStateIcon) {
                    activity.smallImageKey = 'playing';
                    activity.smallImageText = sentenceCase(current[2]);
                }
            } else {
                activity.smallImageKey = 'paused';
                activity.smallImageText = sentenceCase(current[2]);
            }

            let coverSource = 'none';

            if (discordSettings.uploadLocalImage && song) {
                activity.largeImageKey = await resolveUploadedServerCover(song);
                if (requestId !== activityRequestIdRef.current) {
                    return;
                }
                if (activity.largeImageKey) {
                    coverSource = 'uploaded_server_cover';
                }
            }

            if (activity.largeImageKey === undefined && discordSettings.showServerImage && song) {
                if (song._uniqueId === currentSong?._uniqueId && imageUrlRef.current) {
                    if (
                        song._serverType === ServerType.JELLYFIN &&
                        isPublicHttpUrl(imageUrlRef.current)
                    ) {
                        activity.largeImageKey = imageUrlRef.current;
                        coverSource = 'server_jellyfin';
                    } else if (
                        song._serverType === ServerType.NAVIDROME ||
                        song._serverType === ServerType.SUBSONIC
                    ) {
                        try {
                            const info = await api.controller.getAlbumInfo({
                                apiClientProps: {
                                    forceRemoteUrl: true,
                                    serverId: song._serverId,
                                },
                                query: { id: song.albumId },
                            });

                            if (
                                info.imageUrl &&
                                !info.imageUrl.includes(LASTFM_PLACEHOLDER_ID) &&
                                isPublicHttpUrl(info.imageUrl)
                            ) {
                                activity.largeImageKey = info.imageUrl;
                                coverSource = 'server_album_info';
                            }
                        } catch {
                            /* empty */
                        }
                    }
                }
            }

            if (requestId !== activityRequestIdRef.current) {
                return;
            }

            if (activity.largeImageKey === undefined && discordSettings.artSources?.length > 0) {
                const albumArtists = song.albumArtists?.map((artist) => artist.name).join(', ');
                const onlineCover = await discordRpc?.resolveOnlineCover({
                    album: song.album || undefined,
                    artist: artists || albumArtists || undefined,
                    lastfmApiKey,
                    sources: discordSettings.artSources,
                    title: song.name || undefined,
                });

                if (onlineCover) {
                    activity.largeImageKey = onlineCover;
                    coverSource = 'online_fallback';
                }
            }

            if (requestId !== activityRequestIdRef.current) {
                return;
            }

            // Fall back to default icon if not set
            if (!activity.largeImageKey) {
                activity.largeImageKey = 'icon';
                coverSource = 'default_icon';
            }

            const coverSignature = `${song._uniqueId}:${coverSource}:${activity.largeImageKey}`;
            if (lastLoggedCoverRef.current !== coverSignature) {
                lastLoggedCoverRef.current = coverSignature;
                logger.info('Discord RPC artwork resolved', {
                    album: song.album,
                    artist: artists,
                    coverSource,
                    songName: song.name,
                });
            }

            // Initialize if needed
            const isConnected = await discordRpc?.isConnected();
            if (!isConnected) {
                logger.info('Discord RPC was initialized', {
                    clientId: discordSettings.clientId,
                });

                previousEnabledRef.current = true;

                await discordRpc?.initialize(discordSettings.clientId);
            }

            if (requestId !== activityRequestIdRef.current) {
                return;
            }

            logger.debug('Activity was set for Discord RPC', {
                albumName: song.album,
                artistName: song.artists?.[0]?.name,
                currentStatus: current[2],
                currentTime: current[1],
                displayType: discordSettings.displayType,
                hasLargeImage: !!activity.largeImageKey,
                hasTimestamps: !!(activity.startTimestamp && activity.endTimestamp),
                reason,
                showAsListening: discordSettings.showAsListening,
                songName: song.name,
                trackChanged,
                trigger,
            });
            discordRpc?.setActivity(activity);
        },
        [
            discordSettings.artSources,
            discordSettings.showAsListening,
            discordSettings.showServerImage,
            discordSettings.showStateIcon,
            discordSettings.showPaused,
            discordSettings.uploadLocalImage,
            lastfmApiKey,
            discordSettings.clientId,
            discordSettings.displayType,
            discordSettings.linkType,
            lastUniqueId,
            currentSong?._uniqueId,
            isRadioActive,
            radioMetadata?.artist,
            radioMetadata?.title,
            stationName,
        ],
    );

    const debouncedSetActivity = useDebouncedCallback(setActivity, 1000);

    // Quit Discord RPC if it was enabled and is now disabled
    useEffect(() => {
        if ((!discordSettings.enabled || privateMode) && Boolean(previousEnabledRef.current)) {
            logger.info('Discord RPC was quit', {
                enabled: discordSettings.enabled,
                privateMode,
            });

            previousEnabledRef.current = false;

            return discordRpc?.quit();
        }
    }, [discordSettings.clientId, privateMode, discordSettings.enabled]);

    const getCurrentActivityState = useCallback((): ActivityState => {
        const state = usePlayerStore.getState();
        return [
            state.getCurrentSong(),
            useTimestampStoreBase.getState().timestamp,
            state.player.status,
        ];
    }, []);

    const clearRefreshInterval = useCallback(() => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }
    }, []);

    const emitActivityUpdateRef = useRef<(next: ActivityState, trigger: ActivityTrigger) => void>(
        () => {},
    );

    const resetRefreshInterval = useCallback(() => {
        clearRefreshInterval();
        intervalRef.current = setInterval(() => {
            const current = getCurrentActivityState();
            emitActivityUpdateRef.current(current, 'interval');
        }, 15000);
    }, [clearRefreshInterval, getCurrentActivityState]);

    const emitActivityUpdate = useCallback(
        (next: ActivityState, trigger: ActivityTrigger) => {
            debouncedSetActivity(next, trigger);
            resetRefreshInterval();
        },
        [debouncedSetActivity, resetRefreshInterval],
    );

    useEffect(() => {
        emitActivityUpdateRef.current = emitActivityUpdate;
    }, [emitActivityUpdate]);

    useEffect(() => {
        if (!discordSettings.enabled || privateMode) {
            clearRefreshInterval();
            return;
        }

        const initialState = getCurrentActivityState();
        emitActivityUpdate(initialState, 'initial');

        return () => {
            clearRefreshInterval();
        };
    }, [
        clearRefreshInterval,
        discordSettings.enabled,
        emitActivityUpdate,
        getCurrentActivityState,
        privateMode,
    ]);

    usePlayerEvents(
        {
            onCurrentSongChange: ({ song }) => {
                if (!discordEnabledRef.current || privateModeRef.current) {
                    return;
                }

                const playerState = usePlayerStore.getState();
                const activityState: ActivityState = [
                    song,
                    useTimestampStoreBase.getState().timestamp,
                    playerState.player.status,
                ];
                emitActivityUpdateRef.current(activityState, 'track_change');
            },
            onPlayerSeekToTimestamp: ({ timestamp }) => {
                if (!discordEnabledRef.current || privateModeRef.current) {
                    return;
                }

                const playerState = usePlayerStore.getState();
                const activityState: ActivityState = [
                    playerState.getCurrentSong(),
                    timestamp,
                    playerState.player.status,
                ];
                emitActivityUpdateRef.current(activityState, 'seek');
            },
            onPlayerStatus: ({ status }) => {
                if (!discordEnabledRef.current || privateModeRef.current) {
                    return;
                }

                const playerState = usePlayerStore.getState();
                const activityState: ActivityState = [
                    playerState.getCurrentSong(),
                    useTimestampStoreBase.getState().timestamp,
                    status,
                ];
                emitActivityUpdateRef.current(activityState, 'status_change');
            },
        },
        [],
    );
};

const DiscordRpcHookInner = () => {
    useDiscordRpc();
    return null;
};

export const DiscordRpcHook = () => {
    const isElectronEnv = isElectron();
    const isDiscordRpcEnabled = useSettingsStore((state) => state.discord.enabled);
    const isPrivateMode = useAppStore((state) => state.privateMode);
    const discordRpc = isElectronEnv ? window.api.discordRpc : null;

    if (!isElectronEnv || !discordRpc || !isDiscordRpcEnabled || isPrivateMode) {
        return null;
    }

    return React.createElement(DiscordRpcHookInner);
};
