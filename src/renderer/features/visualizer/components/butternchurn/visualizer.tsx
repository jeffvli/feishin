import { createRef, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './visualizer.module.css';

import { useWebAudio } from '/@/renderer/features/player/hooks/use-webaudio';
import { getVisualizerAudioNodes } from '/@/renderer/features/player/utils/get-visualizer-audio-nodes';
import { openVisualizerSettingsModal } from '/@/renderer/features/player/utils/open-visualizer-settings-modal';
import { ComponentErrorBoundary } from '/@/renderer/features/shared/components/component-error-boundary';
import {
    subscribeButterchurnPreset,
    useButterchurnSettings,
    usePlaybackType,
    useSettingsStore,
    useSettingsStoreActions,
} from '/@/renderer/store';
import {
    useFullScreenPlayerStore,
    useFullScreenPlayerStoreActions,
} from '/@/renderer/store/full-screen-player.store';
import { usePlayerStatus } from '/@/renderer/store/player.store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Group } from '/@/shared/components/group/group';
import { Text } from '/@/shared/components/text/text';
import { PlayerStatus, PlayerType } from '/@/shared/types/types';

// Ignore presets that are erroring out
const IGNORED_PRESETS = ['Flexi + Martin - astral projection'];

type ButterchurnCycleFilterSettings = {
    cycleFavoritesOnly?: boolean;
    favoritePresets?: string[];
    ignoredPresets?: string[];
    includeAllPresets: boolean;
    selectedPresets: string[];
};

type ButterchurnVisualizer = {
    connectAudio: (audioNode: AudioNode) => void;
    loadPreset: (preset: any, blendTime: number) => void;
    render: () => void;
    setRendererSize: (width: number, height: number) => void;
};

export function getButterchurnPresetOptions(presets: Record<string, string>) {
    if (!presets) return [];
    return Object.fromEntries(
        Object.entries(presets).filter(([preset]) => !IGNORED_PRESETS.includes(preset)),
    );
}

export function getCyclePresetList(
    presets: Record<string, any>,
    settings: ButterchurnCycleFilterSettings,
): string[] {
    const ignored = new Set(settings.ignoredPresets ?? []);
    const favoritePool = (settings.favoritePresets ?? []).filter(
        (name) => Boolean(presets[name]) && !ignored.has(name),
    );

    if (settings.cycleFavoritesOnly && favoritePool.length > 0) {
        return favoritePool;
    }

    const allPresetNames = Object.keys(presets);
    let presetList = settings.includeAllPresets
        ? allPresetNames
        : settings.selectedPresets.length > 0
          ? settings.selectedPresets.filter((name) => Boolean(presets[name]))
          : allPresetNames;

    if (ignored.size > 0) {
        presetList = presetList.filter((name) => !ignored.has(name));
    }

    return presetList;
}

// Merges every non-image preset bundle shipped in butterchurn-presets (base, extra,
// md1). Skips image.js/imageData.js on purpose since those presets
// depend on separate texture data and are more likely to break/require extra wiring.
let mergedPresetsCache: null | Record<string, any> = null;

export async function loadAllButterchurnPresets(): Promise<Record<string, any>> {
    if (mergedPresetsCache) return mergedPresetsCache;

    const [base, extra, md1] = await Promise.all([
        import('butterchurn-presets/dist/base.js'),
        import('butterchurn-presets/dist/extra.js'),
        import('butterchurn-presets/dist/md1.js'),
    ]);

    const presets = {
        ...base.default,
        ...extra.default,
        ...md1.default,
    };

    mergedPresetsCache = presets;

    return presets;
}

const VisualizerInner = () => {
    const { webAudio } = useWebAudio();
    const canvasRef = createRef<HTMLCanvasElement>();
    const containerRef = createRef<HTMLDivElement>();
    const visualizerRef = useRef<ButterchurnVisualizer | undefined>(undefined);
    const isInitializedRef = useRef(false);
    const [isVisualizerReady, setIsVisualizerReady] = useState(false);
    const [librariesLoaded, setLibrariesLoaded] = useState(false);
    const butterchurnRef = useRef<any>(null);
    const butterchurnPresetsRef = useRef<any>(null);
    const animationFrameRef = useRef<number | undefined>(undefined);
    const resizeObserverRef = useRef<ResizeObserver | undefined>(undefined);
    const cycleTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);
    const cycleStartTimeRef = useRef<number | undefined>(undefined);
    const pauseTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);
    const initialPresetLoadedRef = useRef(false);
    const butterchurnSettings = useButterchurnSettings();
    const opacity = useSettingsStore((store) => store.visualizer.butterchurn.opacity);
    const playbackType = usePlaybackType();
    const { setSettings } = useSettingsStoreActions();
    const playerStatus = usePlayerStatus();
    const isPlaying = playerStatus === PlayerStatus.PLAYING;
    const [resumeInitGeneration, setResumeInitGeneration] = useState(0);
    const wasPlayingRef = useRef(false);
    const isFirstMountRef = useRef(true);
    const prevPlaybackTypeRef = useRef(playbackType);

    useEffect(() => {
        let isMounted = true;

        const loadLibraries = async () => {
            try {
                const [butterchurnModule, mergedPresets] = await Promise.all([
                    import('butterchurn'),
                    loadAllButterchurnPresets(),
                ]);

                if (isMounted) {
                    butterchurnRef.current = butterchurnModule.default;
                    butterchurnPresetsRef.current = getButterchurnPresetOptions(mergedPresets);

                    setLibrariesLoaded(true);
                }
            } catch (error) {
                console.error('Failed to load butterchurn libraries:', error);
            }
        };

        loadLibraries();

        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        const prevType = prevPlaybackTypeRef.current;

        if (isFirstMountRef.current) {
            isFirstMountRef.current = false;
            wasPlayingRef.current = isPlaying;
            prevPlaybackTypeRef.current = playbackType;
            return;
        }

        const wasPlaying = wasPlayingRef.current;
        wasPlayingRef.current = isPlaying;

        if (isPlaying && (!wasPlaying || prevType !== playbackType)) {
            setResumeInitGeneration((g) => g + 1);
        }

        prevPlaybackTypeRef.current = playbackType;
    }, [playbackType, isPlaying]);

    const cleanupVisualizer = () => {
        if (animationFrameRef.current) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = undefined;
        }

        if (cycleTimerRef.current) {
            clearInterval(cycleTimerRef.current);
            cycleTimerRef.current = undefined;
        }

        if (pauseTimerRef.current) {
            clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = undefined;
        }

        if (resizeObserverRef.current) {
            resizeObserverRef.current.disconnect();
            resizeObserverRef.current = undefined;
        }

        visualizerRef.current = undefined;
        isInitializedRef.current = false;
        initialPresetLoadedRef.current = false;
        setIsVisualizerReady(false);
    };

    // Initialize butterchurn instance
    useEffect(() => {
        const { context } = webAudio || {};
        const inputNodes = getVisualizerAudioNodes(webAudio, playbackType);
        const canvas = canvasRef.current;
        const container = containerRef.current;

        const shouldRunForWebPlayback = playbackType === PlayerType.WEB && isPlaying;
        const shouldRunForMpvLoopback =
            playbackType === PlayerType.LOCAL && isPlaying && inputNodes.length > 0;

        const needsInitialization =
            context &&
            inputNodes.length > 0 &&
            canvas &&
            container &&
            (shouldRunForWebPlayback || shouldRunForMpvLoopback) &&
            librariesLoaded &&
            (!isInitializedRef.current || !visualizerRef.current);

        if (!needsInitialization) {
            return;
        }

        const getDimensions = () => {
            const rect = container.getBoundingClientRect();
            return {
                height: rect.height || 600,
                width: rect.width || 800,
            };
        };

        let dimensions = getDimensions();

        // If dimensions are 0, wait for next frame
        if (dimensions.width === 0 || dimensions.height === 0) {
            requestAnimationFrame(() => {
                dimensions = getDimensions();
                if (dimensions.width > 0 && dimensions.height > 0) {
                    initializeVisualizer(dimensions.width, dimensions.height);
                }
            });
        } else {
            initializeVisualizer(dimensions.width, dimensions.height);
        }

        async function initializeVisualizer(width: number, height: number) {
            const nodes = getVisualizerAudioNodes(webAudio, playbackType);
            if (!nodes.length || !canvas || !context || !librariesLoaded) return;

            canvas.width = width;
            canvas.height = height;

            try {
                const butterchurn = butterchurnRef.current;
                if (!butterchurn) return;

                const butterchurnInstance = butterchurn.createVisualizer(context, canvas, {
                    height,
                    width,
                }) as ButterchurnVisualizer;

                for (const node of nodes) {
                    butterchurnInstance.connectAudio(node);
                }

                visualizerRef.current = butterchurnInstance;
                isInitializedRef.current = true;
                setIsVisualizerReady(true);
            } catch (error) {
                console.error('Failed to create butterchurn visualizer:', error);
                isInitializedRef.current = false;
                visualizerRef.current = undefined;
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [webAudio, playbackType, librariesLoaded, resumeInitGeneration]);

    useEffect(() => {
        // Cleanup on unmount or when webAudio changes
        cleanupVisualizer();
    }, [webAudio, playbackType]);

    // Kill visualizer after 5 seconds of pause
    useEffect(() => {
        if (isPlaying) {
            // Clear pause timer if player resumes
            if (pauseTimerRef.current) {
                clearTimeout(pauseTimerRef.current);
                pauseTimerRef.current = undefined;
            }
            return;
        }

        // Player is paused
        if (!visualizerRef.current) return;

        // Start 5-second timer
        pauseTimerRef.current = setTimeout(() => {
            cleanupVisualizer();
            pauseTimerRef.current = undefined;
        }, 5000);

        return () => {
            if (pauseTimerRef.current) {
                clearTimeout(pauseTimerRef.current);
                pauseTimerRef.current = undefined;
            }
        };
    }, [isPlaying, playbackType]);

    // Handle resize
    useEffect(() => {
        const container = containerRef.current;
        const visualizer = visualizerRef.current;
        if (!container || !visualizer) return;

        const handleResize = () => {
            const rect = container.getBoundingClientRect();
            const width = rect.width;
            const height = rect.height;

            if (canvasRef.current) {
                canvasRef.current.width = width;
                canvasRef.current.height = height;
            }

            visualizer.setRendererSize(width, height);
        };

        resizeObserverRef.current = new ResizeObserver(handleResize);
        resizeObserverRef.current.observe(container);

        window.addEventListener('resize', handleResize);

        return () => {
            window.removeEventListener('resize', handleResize);
            if (resizeObserverRef.current) {
                resizeObserverRef.current.disconnect();
                resizeObserverRef.current = undefined;
            }
        };
    }, [isVisualizerReady, canvasRef, containerRef]);

    // Load initial preset when visualizer is ready
    useEffect(() => {
        const visualizer = visualizerRef.current;
        if (!visualizer || !isVisualizerReady || initialPresetLoadedRef.current || !librariesLoaded)
            return;

        const presets = butterchurnPresetsRef.current;
        if (!presets) return;
        const presetNames = Object.keys(presets);

        if (presetNames.length > 0) {
            const currentPreset = useSettingsStore.getState().visualizer.butterchurn.currentPreset;
            const presetName =
                currentPreset && presets[currentPreset] ? currentPreset : presetNames[0];
            const preset = presets[presetName];

            if (preset) {
                visualizer.loadPreset(preset, butterchurnSettings.blendTime || 0.0);
                cycleStartTimeRef.current = Date.now();
                initialPresetLoadedRef.current = true;
            }
        }
    }, [isVisualizerReady, butterchurnSettings.blendTime, librariesLoaded]);

    const isCyclingRef = useRef(false);

    // Handle preset cycling
    useEffect(() => {
        const visualizer = visualizerRef.current;
        if (!visualizer || !butterchurnSettings.cyclePresets || !librariesLoaded) {
            if (cycleTimerRef.current) {
                clearInterval(cycleTimerRef.current);
                cycleTimerRef.current = undefined;
            }
            return;
        }

        const presets = butterchurnPresetsRef.current;

        if (!presets) return;
        const presetList = getCyclePresetList(presets, {
            cycleFavoritesOnly: butterchurnSettings.cycleFavoritesOnly,
            favoritePresets: butterchurnSettings.favoritePresets,
            ignoredPresets: butterchurnSettings.ignoredPresets,
            includeAllPresets: butterchurnSettings.includeAllPresets,
            selectedPresets: butterchurnSettings.selectedPresets,
        });

        if (presetList.length === 0) return;

        // Reset cycle timer when settings change
        cycleStartTimeRef.current = Date.now();

        const cycleToNextPreset = () => {
            const currentVisualizer = visualizerRef.current;
            if (!currentVisualizer) return;

            const currentPresetName =
                useSettingsStore.getState().visualizer.butterchurn.currentPreset;
            let nextPresetName: string;

            if (butterchurnSettings.randomizeNextPreset) {
                // Randomly select a preset (excluding current if there are multiple)
                const availablePresets =
                    presetList.length > 1
                        ? presetList.filter((name) => name !== currentPresetName)
                        : presetList;
                const randomIndex = Math.floor(Math.random() * availablePresets.length);
                nextPresetName = availablePresets[randomIndex];
            } else {
                // Cycle to next preset in order
                const currentIndex = currentPresetName ? presetList.indexOf(currentPresetName) : -1;
                const nextIndex =
                    currentIndex >= 0 && currentIndex < presetList.length - 1
                        ? currentIndex + 1
                        : 0;
                nextPresetName = presetList[nextIndex];
            }

            const nextPreset = presets[nextPresetName];
            if (nextPreset) {
                const currentSettings = useSettingsStore.getState().visualizer.butterchurn;

                isCyclingRef.current = true;

                currentVisualizer.loadPreset(nextPreset, currentSettings.blendTime || 0.0);

                setSettings({
                    visualizer: {
                        butterchurn: {
                            currentPreset: nextPresetName,
                        },
                    },
                });

                cycleStartTimeRef.current = Date.now();
            }
        };

        cycleTimerRef.current = setInterval(() => {
            if (cycleStartTimeRef.current === undefined) {
                cycleStartTimeRef.current = Date.now();
                return;
            }
            const elapsed = (Date.now() - cycleStartTimeRef.current) / 1000; // Convert to seconds
            if (elapsed >= butterchurnSettings.cycleTime) {
                cycleToNextPreset();
            }
        }, 1000);

        return () => {
            if (cycleTimerRef.current) {
                clearInterval(cycleTimerRef.current);
                cycleTimerRef.current = undefined;
            }
        };
    }, [
        isVisualizerReady,
        butterchurnSettings.cyclePresets,
        butterchurnSettings.cycleFavoritesOnly,
        butterchurnSettings.cycleTime,
        butterchurnSettings.favoritePresets,
        butterchurnSettings.includeAllPresets,
        butterchurnSettings.selectedPresets,
        butterchurnSettings.ignoredPresets,
        butterchurnSettings.randomizeNextPreset,
        setSettings,
        librariesLoaded,
    ]);

    useEffect(() => {
        const visualizer = visualizerRef.current;
        if (!visualizer || !isVisualizerReady) return;

        let lastFrameTime = 0;
        const maxFPS = butterchurnSettings.maxFPS;
        const minFrameInterval = maxFPS > 0 ? 1000 / maxFPS : 0;

        const render = (currentTime: number) => {
            const currentVisualizer = visualizerRef.current;
            if (!currentVisualizer) {
                if (animationFrameRef.current) {
                    cancelAnimationFrame(animationFrameRef.current);
                    animationFrameRef.current = undefined;
                }
                return;
            }

            if (maxFPS === 0 || currentTime - lastFrameTime >= minFrameInterval) {
                currentVisualizer.render();
                lastFrameTime = currentTime;
            }
            animationFrameRef.current = requestAnimationFrame(render);
        };

        animationFrameRef.current = requestAnimationFrame(render);

        return () => {
            if (animationFrameRef.current) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = undefined;
            }
        };
    }, [isVisualizerReady, butterchurnSettings.maxFPS]);

    // Handle preset changes via subscriber
    useEffect(() => {
        const unsubscribe = subscribeButterchurnPreset((presetName) => {
            const visualizer = visualizerRef.current;
            if (
                !visualizer ||
                !isVisualizerReady ||
                !librariesLoaded ||
                !presetName ||
                !initialPresetLoadedRef.current
            ) {
                return;
            }

            if (isCyclingRef.current) {
                isCyclingRef.current = false;
                return;
            }

            const presets = butterchurnPresetsRef.current;
            if (!presets) return;

            const preset = presets[presetName];
            if (preset && typeof preset === 'object') {
                visualizer.loadPreset(preset, butterchurnSettings.blendTime || 0.0);
                cycleStartTimeRef.current = Date.now();
            }
        });

        return () => {
            unsubscribe();
        };
    }, [isVisualizerReady, librariesLoaded, butterchurnSettings.blendTime]);

    const shouldRenderContainer = isPlaying || isVisualizerReady || !!webAudio;

    if (!shouldRenderContainer) {
        return null;
    }

    return (
        <div
            className={styles.container}
            ref={containerRef}
            style={{ opacity: isVisualizerReady ? opacity : 0 }}
        >
            <canvas className={styles.canvas} ref={canvasRef} />
            {isVisualizerReady && <CurrentPresetDisplay />}
        </div>
    );
};

const CurrentPresetDisplay = () => {
    const currentPreset = useSettingsStore((store) => store.visualizer.butterchurn.currentPreset);

    return (
        <Text className={styles['preset-overlay']} isNoSelect size="sm">
            {currentPreset}
        </Text>
    );
};

export const Visualizer = () => {
    const { t } = useTranslation();
    const { expanded, visualizerExpanded, visualizerReturnToPlayer } = useFullScreenPlayerStore();
    const { setStore } = useFullScreenPlayerStoreActions();
    const { setSettings } = useSettingsStoreActions();
    const butterchurnSettings = useButterchurnSettings();
    const currentPreset = useSettingsStore((store) => store.visualizer.butterchurn.currentPreset);
    const [presetsLoaded, setPresetsLoaded] = useState(false);
    const butterchurnPresetsRef = useRef<any>(null);

    useEffect(() => {
        let isMounted = true;

        const loadPresets = async () => {
            try {
                const mergedPresets = await loadAllButterchurnPresets();
                if (isMounted) {
                    butterchurnPresetsRef.current = getButterchurnPresetOptions(mergedPresets);
                    setPresetsLoaded(true);
                }
            } catch (error) {
                console.error('Failed to load butterchurn presets:', error);
            }
        };

        loadPresets();

        return () => {
            isMounted = false;
        };
    }, []);

    const getPresetList = useCallback(() => {
        const presets = butterchurnPresetsRef.current;
        if (!presets) return [];
        return getCyclePresetList(presets, {
            cycleFavoritesOnly: butterchurnSettings.cycleFavoritesOnly,
            favoritePresets: butterchurnSettings.favoritePresets,
            ignoredPresets: butterchurnSettings.ignoredPresets,
            includeAllPresets: butterchurnSettings.includeAllPresets,
            selectedPresets: butterchurnSettings.selectedPresets,
        });
    }, [
        butterchurnSettings.cycleFavoritesOnly,
        butterchurnSettings.favoritePresets,
        butterchurnSettings.includeAllPresets,
        butterchurnSettings.selectedPresets,
        butterchurnSettings.ignoredPresets,
    ]);

    const isCurrentPresetFavorite =
        Boolean(currentPreset) &&
        (butterchurnSettings.favoritePresets ?? []).includes(currentPreset!);

    const handleToggleFavoritePreset = () => {
        if (!currentPreset) return;
        const currentFavorites = butterchurnSettings.favoritePresets ?? [];
        const updatedFavorites = currentFavorites.includes(currentPreset)
            ? currentFavorites.filter((name) => name !== currentPreset)
            : [...currentFavorites, currentPreset];

        setSettings({
            visualizer: {
                butterchurn: {
                    favoritePresets: updatedFavorites,
                },
            },
        });
    };

    const handleToggleFullscreen = () => {
        if (visualizerExpanded) {
            setStore({
                expanded: visualizerReturnToPlayer,
                visualizerExpanded: false,
                visualizerReturnToPlayer: false,
            });
        } else {
            setStore({
                expanded: false,
                visualizerExpanded: true,
                visualizerReturnToPlayer: expanded,
            });
        }
    };

    const pickRandomPreset = (presetList: string[], currentPresetName: string | undefined) => {
        const availablePresets =
            presetList.length > 1
                ? presetList.filter((name) => name !== currentPresetName)
                : presetList;
        const randomIndex = Math.floor(Math.random() * availablePresets.length);
        return availablePresets[randomIndex];
    };

    const handleNextPreset = () => {
        if (!presetsLoaded) return;

        const presetList = getPresetList();
        if (presetList.length === 0) return;

        const currentPresetName = useSettingsStore.getState().visualizer.butterchurn.currentPreset;

        let nextPresetName: string;
        if (butterchurnSettings.randomizeNextPreset) {
            nextPresetName = pickRandomPreset(presetList, currentPresetName);
        } else {
            const currentIndex = currentPresetName ? presetList.indexOf(currentPresetName) : -1;
            const nextIndex =
                currentIndex >= 0 && currentIndex < presetList.length - 1 ? currentIndex + 1 : 0;
            nextPresetName = presetList[nextIndex];
        }

        setSettings({
            visualizer: {
                butterchurn: {
                    currentPreset: nextPresetName,
                },
            },
        });
    };

    const handlePreviousPreset = () => {
        if (!presetsLoaded) return;

        const presetList = getPresetList();
        if (presetList.length === 0) return;

        const currentPresetName = useSettingsStore.getState().visualizer.butterchurn.currentPreset;

        let prevPresetName: string;
        if (butterchurnSettings.randomizeNextPreset) {
            prevPresetName = pickRandomPreset(presetList, currentPresetName);
        } else {
            const currentIndex = currentPresetName ? presetList.indexOf(currentPresetName) : -1;
            const prevIndex = currentIndex > 0 ? currentIndex - 1 : presetList.length - 1;
            prevPresetName = presetList[prevIndex];
        }

        setSettings({
            visualizer: {
                butterchurn: {
                    currentPreset: prevPresetName,
                },
            },
        });
    };

    return (
        <div className={styles.container}>
            <Group
                className={styles.iconGroup}
                gap="xs"
                pos="absolute"
                right="var(--theme-spacing-sm)"
                top="var(--theme-spacing-sm)"
            >
                <ActionIcon
                    disabled={!currentPreset}
                    icon="star"
                    iconProps={{
                        color: isCurrentPresetFavorite ? 'warn' : undefined,
                        fill: isCurrentPresetFavorite ? 'warn' : undefined,
                        size: 'lg',
                    }}
                    onClick={handleToggleFavoritePreset}
                    tooltip={{
                        label: isCurrentPresetFavorite
                            ? t('visualizer.unfavoritePreset')
                            : t('visualizer.favoritePreset'),
                    }}
                    variant="subtle"
                />
                <ActionIcon
                    icon={visualizerExpanded ? 'shrink' : 'expand'}
                    iconProps={{ size: 'lg' }}
                    onClick={handleToggleFullscreen}
                    variant="subtle"
                />
                <ActionIcon
                    icon="settings2"
                    iconProps={{ size: 'lg' }}
                    onClick={openVisualizerSettingsModal}
                    variant="subtle"
                />
            </Group>
            <Group
                className={styles.iconGroup}
                gap="xs"
                pos="absolute"
                right="var(--theme-spacing-sm)"
                style={{ bottom: 'var(--theme-spacing-sm)' }}
            >
                <ActionIcon
                    icon="arrowLeftS"
                    iconProps={{ size: 'lg' }}
                    onClick={handlePreviousPreset}
                    variant="subtle"
                />
                <ActionIcon
                    icon="arrowRightS"
                    iconProps={{ size: 'lg' }}
                    onClick={handleNextPreset}
                    variant="subtle"
                />
            </Group>
            <ComponentErrorBoundary>
                <VisualizerInner />
            </ComponentErrorBoundary>
        </div>
    );
};
