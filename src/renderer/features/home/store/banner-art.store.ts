import { del, get, set } from 'idb-keyval';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createWithEqualityFn } from 'zustand/traditional';

const idbStorage: StateStorage = {
    getItem: async (name: string): Promise<null | string> => {
        try {
            const value = await get<string>(name);
            return value ?? null;
        } catch {
            return null;
        }
    },
    removeItem: async (name: string): Promise<void> => {
        try {
            await del(name);
        } catch {
            // ignore
        }
    },
    setItem: async (name: string, value: string): Promise<void> => {
        try {
            await set(name, value);
        } catch {
            // ignore (quota / unavailable)
        }
    },
};

export interface BannerArtState {
    actions: {
        clearAlbumBanner: (albumId: string) => void;
        clearGlobalBanner: () => void;
        setAlbumBanner: (albumId: string, imageUrl: string) => void;
        setGlobalBanner: (imageUrl: string) => void;
        setModalOpen: (open: boolean) => void;
    };
    bannersByAlbumId: Record<string, string>;
    globalBannerUrl: null | string;
    isModalOpen: boolean;
}

export type BannerSource = 'custom' | 'default' | 'global';

export const getBannerSelection = (
    bannersByAlbumId: Record<string, string>,
    globalBannerUrl: null | string | undefined,
    albumId?: string,
): { source: BannerSource; url: null | string } => {
    if (albumId) {
        const custom = bannersByAlbumId[albumId];
        if (custom) return { source: 'custom', url: custom };
    }
    if (globalBannerUrl) return { source: 'global', url: globalBannerUrl };
    return { source: 'default', url: null };
};

export const useBannerArtStore = createWithEqualityFn<BannerArtState>()(
    persist(
        immer((set) => ({
            actions: {
                clearAlbumBanner: (albumId) => {
                    set((state) => {
                        delete state.bannersByAlbumId[albumId];
                    });
                },
                clearGlobalBanner: () => {
                    set((state) => {
                        state.globalBannerUrl = null;
                    });
                },
                setAlbumBanner: (albumId, imageUrl) => {
                    set((state) => {
                        state.bannersByAlbumId[albumId] = imageUrl;
                    });
                },
                setGlobalBanner: (imageUrl) => {
                    set((state) => {
                        state.globalBannerUrl = imageUrl;
                    });
                },
                setModalOpen: (open) => {
                    set((state) => {
                        state.isModalOpen = open;
                    });
                },
            },
            bannersByAlbumId: {},
            globalBannerUrl: null,
            isModalOpen: false,
        })),
        {
            merge: (persisted, current) => {
                const persistedState = (persisted as Partial<BannerArtState>) || {};
                return {
                    ...current,
                    ...persistedState,
                    actions: current.actions,
                    bannersByAlbumId: {
                        ...(current.bannersByAlbumId || {}),
                        ...(persistedState.bannersByAlbumId || {}),
                    },
                    globalBannerUrl:
                        typeof persistedState.globalBannerUrl === 'string'
                            ? persistedState.globalBannerUrl
                            : (current.globalBannerUrl ?? null),
                    isModalOpen: false,
                };
            },
            name: 'ciel_manas_album_banners',
            partialize: (state) => ({
                bannersByAlbumId: state.bannersByAlbumId,
                globalBannerUrl: state.globalBannerUrl,
            }),
            storage: createJSONStorage(() => idbStorage),
            version: 2,
        },
    ),
);

export const useAlbumCustomBanner = (albumId?: string) =>
    useBannerArtStore((state) =>
        albumId ? state.bannersByAlbumId[albumId] || undefined : undefined,
    );

export const useBannerSelection = (albumId?: string) =>
    useBannerArtStore((state) =>
        getBannerSelection(state.bannersByAlbumId, state.globalBannerUrl, albumId),
    );

export const useBannerArtActions = () => useBannerArtStore((state) => state.actions);

export const useBannerModalOpen = () => useBannerArtStore((state) => state.isModalOpen);

// Pure helpers (exported for tests) - keep behavior identical to actions.
export const bannerArtSet = (
    bannersByAlbumId: Record<string, string>,
    albumId: string,
    imageUrl: string,
): Record<string, string> => ({
    ...bannersByAlbumId,
    [albumId]: imageUrl,
});

export const bannerArtClear = (
    bannersByAlbumId: Record<string, string>,
    albumId: string,
): Record<string, string> => {
    const next = { ...bannersByAlbumId };
    delete next[albumId];
    return next;
};
