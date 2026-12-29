import type { Genre, Song } from '/@/shared/types/domain-types';

import { ServerType } from '/@/shared/types/domain-types';

export const computeAutoDjTrySimilarSongs = (
    musicFolderId: string | string[] | undefined,
    hasSimilarSongsMusicFolder: boolean,
): boolean => {
    const hasMusicFolder = Boolean(
        musicFolderId && (Array.isArray(musicFolderId) ? musicFolderId.length > 0 : true),
    );

    return !hasMusicFolder || hasSimilarSongsMusicFolder || hasMusicFolder;
};

export const isSongInSelectedMusicFolders = (
    song: Song,
    musicFolderId: string | string[] | undefined,
): boolean => {
    if (!musicFolderId) {
        return true;
    }

    const selectedFolders = Array.isArray(musicFolderId) ? musicFolderId : [musicFolderId];

    if (selectedFolders.length === 0) {
        return true;
    }

    if (song._serverType === ServerType.NAVIDROME && song.libraryId != null) {
        return selectedFolders.includes(String(song.libraryId));
    }

    return true;
};

export const autoDjGenreIdsForSongGenre = (genre: Genre, serverType: ServerType): string[] => {
    if (serverType === ServerType.JELLYFIN) {
        return [genre.id];
    }

    if (serverType === ServerType.NAVIDROME || serverType === ServerType.SUBSONIC) {
        return [genre.name];
    }

    return [genre.id];
};
