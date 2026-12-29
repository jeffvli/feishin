import { ipcRenderer } from 'electron';

import type {
    ResolveOnlineAlbumCoverParams,
    ResolveOnlineArtistImageParams,
} from '../main/features/core/artist-image';

const resolveOnlineAlbumCover = (params: ResolveOnlineAlbumCoverParams): Promise<null | string> => {
    return ipcRenderer.invoke('artist-image-resolve-album', params);
};

const resolveOnlineImage = (params: ResolveOnlineArtistImageParams): Promise<null | string> => {
    return ipcRenderer.invoke('artist-image-resolve-online', params);
};

export const artistImage = {
    resolveOnlineAlbumCover,
    resolveOnlineImage,
};
