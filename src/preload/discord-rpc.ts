import type { SetActivity } from '@xhayper/discord-rpc';

import { ipcRenderer } from 'electron';

import { DiscordArtSource } from '/@/shared/types/domain-types';

const initialize = (clientId: string) => {
    const client = ipcRenderer.invoke('discord-rpc-initialize', clientId);
    return client;
};

const isConnected = () => {
    const isConnected = ipcRenderer.invoke('discord-rpc-is-connected');
    return isConnected;
};

const clearActivity = () => {
    ipcRenderer.invoke('discord-rpc-clear-activity');
};

const setActivity = (activity: SetActivity) => {
    ipcRenderer.invoke('discord-rpc-set-activity', activity);
};

const quit = () => {
    ipcRenderer.invoke('discord-rpc-quit');
};

const getCachedImage = (cacheKey: string): Promise<null | string> => {
    return ipcRenderer.invoke('discord-rpc-get-cached-image', cacheKey);
};

const uploadImage = (params: {
    bytes: Uint8Array;
    cacheKey: string;
    mimeType?: string;
}): Promise<null | string> => {
    return ipcRenderer.invoke('discord-rpc-upload-image', params);
};

const resolveOnlineCover = (params: {
    album?: string;
    artist?: string;
    lastfmApiKey?: string;
    sources?: DiscordArtSource[];
    title?: string;
}): Promise<null | string> => {
    return ipcRenderer.invoke('discord-rpc-resolve-online-cover', params);
};

export const discordRpc = {
    clearActivity,
    getCachedImage,
    initialize,
    isConnected,
    quit,
    resolveOnlineCover,
    setActivity,
    uploadImage,
};

export type DiscordRpc = typeof discordRpc;
