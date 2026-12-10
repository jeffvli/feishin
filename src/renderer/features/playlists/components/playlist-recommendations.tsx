import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './playlist-recommendations.module.css';

import { api } from '/@/renderer/api';
import { ItemImage } from '/@/renderer/components/item-image/item-image';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import { playlistsQueries } from '/@/renderer/features/playlists/api/playlists-api';
import { useAddToPlaylist } from '/@/renderer/features/playlists/mutations/add-to-playlist-mutation';
import { searchQueries } from '/@/renderer/features/search/api/search-api';
import { songsQueries } from '/@/renderer/features/songs/api/songs-api';
import { logger } from '/@/renderer/utils/logger';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Button } from '/@/shared/components/button/button';
import { ExplicitIndicator } from '/@/shared/components/explicit-indicator/explicit-indicator';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { ScrollArea } from '/@/shared/components/scroll-area/scroll-area';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';
import { useDebouncedValue } from '/@/shared/hooks/use-debounced-value';
import { useLocalStorage } from '/@/shared/hooks/use-local-storage';
import {
    LibraryItem,
    Song,
    SongListQuery,
    SongListSort,
    SortOrder,
} from '/@/shared/types/domain-types';
import { Play } from '/@/shared/types/types';

const VISIBLE_COUNT = 10;
const SEEDS_PER_FETCH = 5;
const SIMILAR_PER_SEED = 20;

const shuffle = <T,>(items: T[]) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

type PlaylistRecommendationsProps = {
    playlistId: string;
    serverId: string;
};

export const PlaylistRecommendations = ({ playlistId, serverId }: PlaylistRecommendationsProps) => {
    const { t } = useTranslation();
    const queryClient = useQueryClient();

    const [collapsed, setCollapsed] = useLocalStorage<boolean>({
        defaultValue: false,
        key: 'playlist-recommendations-collapsed',
    });

    const songsQuery = useQuery(playlistsQueries.songList({ query: { id: playlistId }, serverId }));

    // Ids already in the playlist plus ids added in this session (before the refetch lands)
    const addedIds = useRef(new Set<string>());
    const playlistIds = useMemo(
        () => new Set((songsQuery.data?.items ?? []).map((song) => song.id)),
        [songsQuery.data],
    );
    const playlistIdsRef = useRef(playlistIds);
    const playlistSongsRef = useRef<Song[]>([]);
    playlistSongsRef.current = songsQuery.data?.items ?? [];
    playlistIdsRef.current = new Set([...addedIds.current, ...playlistIds]);

    const [visible, setVisible] = useState<Song[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
    const pool = useRef<Song[]>([]);
    const seen = useRef(new Set<string>());
    const usedSeeds = useRef(new Set<string>());

    const fetchCandidates = useCallback(
        async (extraSeeds: string[]) => {
            const fresh = shuffle(
                [...playlistIdsRef.current].filter((id) => !usedSeeds.current.has(id)),
            );
            // When every seed was used, start over so "refresh" keeps working
            const fallback = fresh.length ? fresh : shuffle([...playlistIdsRef.current]);
            const seeds = [...new Set([...extraSeeds, ...fallback])].slice(0, SEEDS_PER_FETCH);
            seeds.forEach((id) => usedSeeds.current.add(id));

            const results = await Promise.allSettled(
                seeds.map((songId) =>
                    queryClient.fetchQuery(
                        songsQueries.similar({
                            query: { count: SIMILAR_PER_SEED, songId },
                            serverId,
                        }),
                    ),
                ),
            );

            const lists: Song[][] = results.flatMap((result) => {
                if (result.status === 'fulfilled') return [result.value ?? []];
                logger.warn('Playlist recommendations: similar songs failed', {
                    reason: String(result.reason),
                });
                return [];
            });

            // Library fallback: similar songs need external data (Navidrome only returns them
            // with a Last.fm key), so also pull songs from the same artists and genres.
            const seedSongs = playlistSongsRef.current.filter((song) => seeds.includes(song.id));
            const artistIds = [
                ...new Set(seedSongs.flatMap((song) => song.artists.map((artist) => artist.id))),
            ].slice(0, 3);
            const genreIds = [
                ...new Set(seedSongs.flatMap((song) => song.genres.map((genre) => genre.id))),
            ].slice(0, 2);
            const librarySongs = (query: Partial<SongListQuery>) =>
                api.controller
                    .getSongList({
                        apiClientProps: { serverId },
                        query: {
                            limit: SIMILAR_PER_SEED,
                            sortBy: SongListSort.RANDOM,
                            sortOrder: SortOrder.ASC,
                            startIndex: 0,
                            ...query,
                        },
                    })
                    .then((res) => res?.items ?? []);
            const libraryResults = await Promise.allSettled([
                ...artistIds.map((id) => librarySongs({ artistIds: [id] })),
                ...genreIds.map((id) => librarySongs({ genreIds: [id] })),
                librarySongs({}),
            ]);
            libraryResults.forEach((result) => {
                if (result.status === 'fulfilled') lists.push(result.value);
                else
                    logger.warn('Playlist recommendations: library fallback failed', {
                        reason: String(result.reason),
                    });
            });

            // Round-robin across sources so one artist does not take over the list.
            // Similar songs come first, then artists, genres and random picks.
            const merged: Song[] = [];
            for (let i = 0; i < SIMILAR_PER_SEED; i++) {
                lists.forEach((list) => list[i] && merged.push(list[i]));
            }
            return merged;
        },
        [queryClient, serverId],
    );

    const visibleRef = useRef<Song[]>([]);
    const loadingCount = useRef(0);

    // Keeps the current order, drops songs already in the playlist, appends pool songs
    const fill = useCallback(() => {
        const next = visibleRef.current.filter((song) => !playlistIdsRef.current.has(song.id));
        const taken = new Set(next.map((song) => song.id));
        const rest: Song[] = [];
        for (const song of pool.current) {
            const isCandidate =
                !playlistIdsRef.current.has(song.id) &&
                !seen.current.has(song.id) &&
                !taken.has(song.id);
            if (!isCandidate) continue;
            taken.add(song.id);
            if (next.length < VISIBLE_COUNT) next.push(song);
            else rest.push(song);
        }
        pool.current = rest;
        next.forEach((song) => seen.current.add(song.id));
        visibleRef.current = next;
        setVisible(next);
        return next.length;
    }, []);

    const topUp = useCallback(
        async (extraSeeds: string[] = []) => {
            if (fill() >= VISIBLE_COUNT || playlistIdsRef.current.size === 0) return;

            loadingCount.current += 1;
            setIsLoading(true);
            try {
                pool.current = [...pool.current, ...(await fetchCandidates(extraSeeds))];
            } finally {
                loadingCount.current -= 1;
                setIsLoading(loadingCount.current > 0);
            }
            fill();
        },
        [fetchCandidates, fill],
    );

    const hasSongs = playlistIds.size > 0;
    const initialized = useRef(false);
    useEffect(() => {
        if (initialized.current || !songsQuery.isSuccess || !hasSongs) return;
        initialized.current = true;
        topUp();
    }, [hasSongs, songsQuery.isSuccess, topUp]);

    // mutateAsync: per-call mutate() callbacks only fire for the latest call on rapid clicks
    const { mutateAsync: addToPlaylist } = useAddToPlaylist({});
    const addSong = useCallback(
        async (song: Song, onAdded?: () => void) => {
            setPendingIds((prev) => new Set(prev).add(song.id));
            try {
                await addToPlaylist({
                    apiClientProps: { serverId },
                    body: { songId: [song.id] },
                    query: { id: playlistId },
                });
                addedIds.current.add(song.id);
                playlistIdsRef.current = new Set(playlistIdsRef.current).add(song.id);
                onAdded?.();
            } catch (err) {
                toast.error({ message: (err as Error).message, title: t('error.genericError') });
            } finally {
                setPendingIds((prev) => {
                    const next = new Set(prev);
                    next.delete(song.id);
                    return next;
                });
            }
        },
        [addToPlaylist, playlistId, serverId, t],
    );

    const handleAddRecommendation = (song: Song) => addSong(song, () => topUp([song.id]));

    const handleRefresh = () => {
        if (isLoading) return;
        visibleRef.current = [];
        topUp();
    };

    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm = ''] = useDebouncedValue(searchTerm.trim(), 300);
    const searchQuery = useQuery(
        searchQueries.search({
            options: { enabled: debouncedSearchTerm.length > 0 },
            query: {
                albumArtistLimit: 0,
                albumLimit: 0,
                query: debouncedSearchTerm,
                songLimit: VISIBLE_COUNT,
            },
            serverId,
        }),
    );
    const [, forceRender] = useState(0);
    const isSearching = debouncedSearchTerm.length > 0;
    const searchResults = (searchQuery.data?.songs ?? []).filter(
        (song) => !playlistIds.has(song.id) && !addedIds.current.has(song.id),
    );

    return (
        <div className={styles.container}>
            <Group className={styles.header} justify="space-between" wrap="nowrap">
                <div>
                    <Text fw={700} size="lg">
                        {t('page.playlist.recommendations.title')}
                    </Text>
                    {!collapsed && (
                        <Text isMuted size="sm">
                            {t('page.playlist.recommendations.subtitle')}
                        </Text>
                    )}
                </div>
                <ActionIcon
                    icon={collapsed ? 'arrowUpS' : 'arrowDownS'}
                    onClick={() => setCollapsed(!collapsed)}
                    tooltip={{
                        label: collapsed ? t('common.expand') : t('common.collapse'),
                    }}
                    variant="subtle"
                />
            </Group>

            {!collapsed && (
                <>
                    <TextInput
                        className={styles.search}
                        leftSection={<Icon icon="search" />}
                        onChange={(event) => setSearchTerm(event.currentTarget.value)}
                        placeholder={t('page.playlist.recommendations.searchPlaceholder')}
                        size="sm"
                        value={searchTerm}
                    />
                    <ScrollArea className={styles.scroll}>
                        {isSearching ? (
                            searchQuery.isFetching && !searchResults.length ? (
                                <Spinner container size={25} />
                            ) : searchResults.length ? (
                                searchResults.map((song) => (
                                    <RecommendationRow
                                        isPending={pendingIds.has(song.id)}
                                        key={song.id}
                                        onAdd={() => addSong(song, () => forceRender((n) => n + 1))}
                                        song={song}
                                    />
                                ))
                            ) : (
                                <Text className={styles.message} isMuted size="sm">
                                    {t('page.playlist.recommendations.noResults')}
                                </Text>
                            )
                        ) : !hasSongs && songsQuery.isSuccess ? (
                            <Text className={styles.message} isMuted size="sm">
                                {t('page.playlist.recommendations.emptyPlaylist')}
                            </Text>
                        ) : (
                            <>
                                {visible.map((song) => (
                                    <RecommendationRow
                                        isPending={pendingIds.has(song.id)}
                                        key={song.id}
                                        onAdd={() => handleAddRecommendation(song)}
                                        song={song}
                                    />
                                ))}
                                {isLoading && <Spinner container size={25} />}
                                {!isLoading && !visible.length && hasSongs && (
                                    <Text className={styles.message} isMuted size="sm">
                                        {t('page.playlist.recommendations.noRecommendations')}
                                    </Text>
                                )}
                            </>
                        )}
                    </ScrollArea>
                    {!isSearching && hasSongs && (
                        <Group justify="flex-end">
                            <Button
                                disabled={isLoading}
                                onClick={handleRefresh}
                                size="compact-sm"
                                variant="subtle"
                            >
                                {t('page.playlist.recommendations.refresh')}
                            </Button>
                        </Group>
                    )}
                </>
            )}
        </div>
    );
};

type RecommendationRowProps = {
    isPending: boolean;
    onAdd: () => void;
    song: Song;
};

const RecommendationRow = ({ isPending, onAdd, song }: RecommendationRowProps) => {
    const { t } = useTranslation();
    const { addToQueueByData } = usePlayer();

    return (
        <div className={styles.row} onDoubleClick={() => addToQueueByData([song], Play.NOW)}>
            <ItemImage
                className={styles.image}
                containerClassName={styles.imageContainer}
                explicitStatus={null}
                id={song.imageId}
                itemType={LibraryItem.SONG}
                src={song.imageUrl}
                type="table"
            />
            <div className={styles.title}>
                <Text fw={500} lineClamp={1} size="sm">
                    {song.name}
                </Text>
                <Text isMuted lineClamp={1} size="xs">
                    <ExplicitIndicator explicitStatus={song.explicitStatus} size="sm" />
                    {song.artists.map((artist) => artist.name).join(', ')}
                </Text>
            </div>
            <Text className={styles.album} isMuted lineClamp={1} size="sm">
                {song.album}
            </Text>
            <Button
                loading={isPending}
                onClick={onAdd}
                radius="xl"
                size="compact-sm"
                variant="outline"
            >
                {t('page.playlist.recommendations.add')}
            </Button>
        </div>
    );
};
