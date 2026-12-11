import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { shuffle } from 'lodash';
import { CSSProperties, memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { generatePath, Link } from 'react-router';

import styles from './featured-genres.module.css';

import { api } from '/@/renderer/api';
import { queryKeys } from '/@/renderer/api/query-keys';
import { genresQueries } from '/@/renderer/features/genres/api/genres-api';
import { useIsPlayerFetching, usePlayer } from '/@/renderer/features/player/context/player-context';
import { useContainerQuery } from '/@/renderer/hooks';
import { AppRoute } from '/@/renderer/router/routes';
import { useCurrentServer, useCurrentServerId } from '/@/renderer/store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Button } from '/@/shared/components/button/button';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { TextTitle } from '/@/shared/components/text-title/text-title';
import { toast } from '/@/shared/components/toast/toast';
import { Genre, GenreListSort, Played, ServerType, SortOrder } from '/@/shared/types/domain-types';
import { Play } from '/@/shared/types/types';
import { stringToColor } from '/@/shared/utils/string-to-color';

function getGenresToShow(breakpoints: {
    isLargerThanLg: boolean;
    isLargerThanMd: boolean;
    isLargerThanSm: boolean;
    isLargerThanXl: boolean;
    isLargerThanXxl: boolean;
    isLargerThanXxxl: boolean;
}) {
    if (breakpoints.isLargerThanXxxl) {
        return 18;
    }

    if (breakpoints.isLargerThanXxl) {
        return 15;
    }

    if (breakpoints.isLargerThanXl) {
        return 12;
    }

    if (breakpoints.isLargerThanLg) {
        return 12;
    }

    if (breakpoints.isLargerThanMd) {
        return 12;
    }

    if (breakpoints.isLargerThanSm) {
        return 8;
    }

    return 6;
}

export const FeaturedGenres = () => {
    const { t } = useTranslation();
    const server = useCurrentServer();
    const { ref, ...cq } = useContainerQuery({
        lg: 900,
        md: 600,
        sm: 360,
    });

    const genresQuery = useSuspenseQuery({
        ...genresQueries.list({
            query: {
                limit: -1,
                sortBy: GenreListSort.NAME,
                sortOrder: SortOrder.ASC,
                startIndex: 0,
            },
            serverId: server?.id,
        }),
        queryKey: [server.id, 'home', 'featured-genres'],
    });

    const randomGenres = useMemo(() => {
        if (!genresQuery.data?.items) return [];
        return shuffle(genresQuery.data.items);
    }, [genresQuery.data]);

    const genresToShow = useMemo(() => {
        return getGenresToShow({
            isLargerThanLg: cq.isLg,
            isLargerThanMd: cq.isMd,
            isLargerThanSm: cq.isSm,
            isLargerThanXl: cq.isXl,
            isLargerThanXxl: cq.is2xl,
            isLargerThanXxxl: cq.is3xl,
        });
    }, [cq.isLg, cq.isMd, cq.isSm, cq.isXl, cq.is2xl, cq.is3xl]);

    const visibleGenres = useMemo(() => {
        return randomGenres.slice(0, genresToShow);
    }, [randomGenres, genresToShow]);

    return (
        <div className={styles.container} ref={ref}>
            {cq.isCalculated && (
                <>
                    <Group align="flex-end" justify="space-between">
                        <TextTitle fw={700} isNoSelect order={3}>
                            {t('entity.genre', { count: 2 })}
                        </TextTitle>
                        <Button
                            component={Link}
                            size="compact-sm"
                            to={AppRoute.LIBRARY_GENRES}
                            variant="subtle"
                        >
                            {t('action.viewMore')}
                        </Button>
                    </Group>
                    <div className={styles.grid}>
                        {visibleGenres.map((genre) => (
                            <GenreItem genre={genre} key={genre.id} />
                        ))}
                    </div>
                </>
            )}
        </div>
    );
};

const GenrePlayButton = ({ genre }: { genre: Genre }) => {
    const { t } = useTranslation();
    const queryClient = useQueryClient();
    const isPlayerFetching = useIsPlayerFetching();
    const player = usePlayer();
    const serverId = useCurrentServerId();
    const genreFilter = genre._serverType === ServerType.JELLYFIN ? genre.id : genre.name;

    const handlePlay = useCallback(async () => {
        if (!serverId) return;
        try {
            const data = await queryClient.fetchQuery({
                gcTime: 0,
                queryFn: () => {
                    return api.controller.getRandomSongList({
                        apiClientProps: { serverId },
                        query: {
                            genre: genreFilter,
                            limit: 100,
                            played: Played.All,
                        },
                    });
                },
                queryKey: queryKeys.player.fetch(),
                staleTime: 0,
            });

            player.addToQueueByData(data?.items || [], Play.NOW);
        } catch {
            toast.error({ message: t('error.genericError') });
        }
    }, [genreFilter, player, queryClient, serverId, t]);

    const label = t('player.playRandom');

    return (
        <ActionIcon
            aria-label={`${label}: ${genre.name}`}
            className={styles.playButton}
            icon="mediaPlay"
            loading={isPlayerFetching}
            onClick={handlePlay}
            radius="xl"
            tooltip={{ label }}
        />
    );
};

const GenreItem = memo(({ genre }: { genre: Genre }) => {
    const { t } = useTranslation();
    const { color } = stringToColor(genre.name);
    const path = generatePath(AppRoute.LIBRARY_GENRES_DETAIL, { genreId: genre.id });

    return (
        <div className={styles.genreCard} style={{ '--genre-color': color } as CSSProperties}>
            <Link className={styles.genreLink} state={{ item: genre }} to={path}>
                <span aria-hidden className={styles.genreIcon}>
                    <Icon icon="genre" size="sm" />
                </span>
                <span className={styles.genreName}>{genre.name}</span>
                {genre.songCount !== null && (
                    <span className={styles.genreCount}>
                        {t('entity.trackWithCount', { count: genre.songCount })}
                    </span>
                )}
            </Link>
            <GenrePlayButton genre={genre} />
        </div>
    );
});

GenreItem.displayName = 'GenreItem';
