import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

import { useSearchTermFilter } from '/@/renderer/features/shared/hooks/use-search-term-filter';
import { useSortByFilter } from '/@/renderer/features/shared/hooks/use-sort-by-filter';
import { useSortOrderFilter } from '/@/renderer/features/shared/hooks/use-sort-order-filter';
import { FILTER_KEYS } from '/@/renderer/features/shared/utils';
import {
    parseArrayParam,
    parseBooleanParam,
    parseCustomFiltersParam,
    parseIntParam,
    setJsonSearchParam,
    setMultipleSearchParams,
    setSearchParam,
} from '/@/renderer/utils/query-params';
import { runInUrlTransition } from '/@/renderer/utils/url-transition';
import { SongListSort, SortOrder } from '/@/shared/types/domain-types';
import { ItemListKey } from '/@/shared/types/types';

export const useSongListFilters = (listKey?: ItemListKey) => {
    const resolvedListKey = listKey ?? ItemListKey.SONG;

    const { sortBy } = useSortByFilter<SongListSort>(SongListSort.NAME, resolvedListKey);

    const { sortOrder } = useSortOrderFilter(SortOrder.ASC, resolvedListKey);

    const { searchTerm, setSearchTerm } = useSearchTermFilter('');

    const [searchParams, setSearchParams] = useSearchParams();

    const genreId = useMemo(
        () => parseArrayParam(searchParams, FILTER_KEYS.SONG.GENRE_ID),
        [searchParams],
    );

    const artistIds = useMemo(
        () => parseArrayParam(searchParams, FILTER_KEYS.SONG.ARTIST_IDS),
        [searchParams],
    );

    const minYear = useMemo(
        () => parseIntParam(searchParams, FILTER_KEYS.SONG.MIN_YEAR),
        [searchParams],
    );

    const maxYear = useMemo(
        () => parseIntParam(searchParams, FILTER_KEYS.SONG.MAX_YEAR),
        [searchParams],
    );

    const favorite = useMemo(
        () => parseBooleanParam(searchParams, FILTER_KEYS.SONG.FAVORITE),
        [searchParams],
    );

    const hasRating = useMemo(
        () => parseBooleanParam(searchParams, FILTER_KEYS.SONG.HAS_RATING),
        [searchParams],
    );

    const custom = useMemo(
        () => parseCustomFiltersParam(searchParams, FILTER_KEYS.SONG._CUSTOM),
        [searchParams],
    );

    const setGenreId = useCallback(
        (value: null | string[]) => {
            runInUrlTransition(() => {
                setSearchParams((prev) => setSearchParam(prev, FILTER_KEYS.SONG.GENRE_ID, value), {
                    replace: true,
                });
            });
        },
        [setSearchParams],
    );

    const setArtistIds = useCallback(
        (value: null | string[]) => {
            runInUrlTransition(() => {
                setSearchParams(
                    (prev) => setSearchParam(prev, FILTER_KEYS.SONG.ARTIST_IDS, value),
                    {
                        replace: true,
                    },
                );
            });
        },
        [setSearchParams],
    );

    const setMinYear = useCallback(
        (value: null | number) => {
            runInUrlTransition(() => {
                setSearchParams((prev) => setSearchParam(prev, FILTER_KEYS.SONG.MIN_YEAR, value), {
                    replace: true,
                });
            });
        },
        [setSearchParams],
    );

    const setMaxYear = useCallback(
        (value: null | number) => {
            runInUrlTransition(() => {
                setSearchParams((prev) => setSearchParam(prev, FILTER_KEYS.SONG.MAX_YEAR, value), {
                    replace: true,
                });
            });
        },
        [setSearchParams],
    );

    const setFavorite = useCallback(
        (value: boolean | null) => {
            runInUrlTransition(() => {
                setSearchParams((prev) => setSearchParam(prev, FILTER_KEYS.SONG.FAVORITE, value), {
                    replace: true,
                });
            });
        },
        [setSearchParams],
    );

    const setHasRating = useCallback(
        (value: boolean | null) => {
            runInUrlTransition(() => {
                setSearchParams(
                    (prev) => setSearchParam(prev, FILTER_KEYS.SONG.HAS_RATING, value),
                    {
                        replace: true,
                    },
                );
            });
        },
        [setSearchParams],
    );

    const setCustom = useCallback(
        (
            value:
                | ((prev: null | Record<string, any>) => null | Record<string, any>)
                | null
                | Record<string, any>,
        ) => {
            runInUrlTransition(() => {
                setSearchParams(
                    (prev) => {
                        const currentCustom = parseCustomFiltersParam(
                            prev,
                            FILTER_KEYS.SONG._CUSTOM,
                        );
                        // A plain object is a partial update, e.g. one tag filter
                        // changing. Merge it into the existing custom filters so
                        // other tag filters stay applied, matching the album list.
                        // Entries set to null or undefined remove that filter.
                        // An updater function receives the current filters and
                        // returns the complete replacement, as before.
                        let newValue: null | Record<string, any>;
                        if (typeof value === 'function') {
                            newValue = value(currentCustom ?? null);
                        } else if (value === null) {
                            newValue = null;
                        } else {
                            newValue = Object.fromEntries(
                                Object.entries({ ...currentCustom, ...value }).filter(
                                    ([, entryValue]) =>
                                        entryValue !== null && entryValue !== undefined,
                                ),
                            );
                        }
                        // Convert empty objects to null to clear them from URL
                        if (
                            newValue &&
                            typeof newValue === 'object' &&
                            Object.keys(newValue).length === 0
                        ) {
                            newValue = null;
                        }
                        return setJsonSearchParam(prev, FILTER_KEYS.SONG._CUSTOM, newValue);
                    },
                    { replace: true },
                );
            });
        },
        [setSearchParams],
    );

    const clear = useCallback(() => {
        runInUrlTransition(() => {
            setSearchParams(
                (prev) =>
                    setMultipleSearchParams(
                        prev,
                        {
                            [FILTER_KEYS.SHARED.SEARCH_TERM]: null,
                            [FILTER_KEYS.SONG._CUSTOM]: null,
                            [FILTER_KEYS.SONG.ARTIST_IDS]: null,
                            [FILTER_KEYS.SONG.FAVORITE]: null,
                            [FILTER_KEYS.SONG.GENRE_ID]: null,
                            [FILTER_KEYS.SONG.HAS_RATING]: null,
                            [FILTER_KEYS.SONG.MAX_YEAR]: null,
                            [FILTER_KEYS.SONG.MIN_YEAR]: null,
                        },
                        new Set([FILTER_KEYS.SONG._CUSTOM]),
                    ),
                { replace: true },
            );
        });
    }, [setSearchParams]);

    const query = useMemo(
        () => ({
            [FILTER_KEYS.SHARED.SEARCH_TERM]: searchTerm ?? undefined,
            [FILTER_KEYS.SHARED.SORT_BY]: sortBy ?? undefined,
            [FILTER_KEYS.SHARED.SORT_ORDER]: sortOrder ?? undefined,
            [FILTER_KEYS.SONG._CUSTOM]: custom ?? undefined,
            [FILTER_KEYS.SONG.ARTIST_IDS]: artistIds ?? undefined,
            [FILTER_KEYS.SONG.FAVORITE]: favorite ?? undefined,
            [FILTER_KEYS.SONG.GENRE_ID]: genreId ?? undefined,
            [FILTER_KEYS.SONG.HAS_RATING]: hasRating ?? undefined,
            [FILTER_KEYS.SONG.MAX_YEAR]: maxYear ?? undefined,
            [FILTER_KEYS.SONG.MIN_YEAR]: minYear ?? undefined,
        }),
        [
            searchTerm,
            sortBy,
            sortOrder,
            custom,
            artistIds,
            favorite,
            genreId,
            hasRating,
            maxYear,
            minYear,
        ],
    );

    return {
        clear,
        query,
        setArtistIds,
        setCustom,
        setFavorite,
        setGenreId,
        setHasRating,
        setMaxYear,
        setMinYear,
        setSearchTerm,
    };
};
