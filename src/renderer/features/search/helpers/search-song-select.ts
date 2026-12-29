import { generatePath } from 'react-router';

import { AppRoute } from '/@/renderer/router/routes';
import { Song } from '/@/shared/types/domain-types';

export type SearchSongSelectCallbacks = {
    navigateToAlbum: (path: string) => void;
    onComplete?: () => void;
    playSong: (song: Song) => void;
};

/**
 * Resolves cmdk search song row selection: library tracks open their album;
 * online / search-only tracks (no albumId) start playback instead.
 */
export const handleSearchSongItemSelect = (
    song: Song,
    callbacks: SearchSongSelectCallbacks,
): void => {
    if (song.albumId) {
        callbacks.navigateToAlbum(
            generatePath(AppRoute.LIBRARY_ALBUMS_DETAIL, { albumId: song.albumId }),
        );
    } else {
        callbacks.playSong(song);
    }

    callbacks.onComplete?.();
};
