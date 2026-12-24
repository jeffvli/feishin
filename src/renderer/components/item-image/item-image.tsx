import { useQuery } from '@tanstack/react-query';
import isElectron from 'is-electron';
import { memo, SyntheticEvent, useEffect, useMemo, useState } from 'react';
import z from 'zod';

import { api } from '/@/renderer/api';
import { queryKeys } from '/@/renderer/api/query-keys';
import {
    GeneralSettingsSchema,
    getServerById,
    useAuthStore,
    useCurrentServerId,
    useGeneralSettings,
    useImagePlaceholderPriority,
    useImageRes,
    useLastfmApiKey,
    useOnlineArtistImageSettings,
    useSettingsStore,
} from '/@/renderer/store';
import { BaseImage, ImageProps } from '/@/shared/components/image/image';
import { useImageHashUrl } from '/@/shared/hooks/use-image-hash-url';
import { ExplicitStatus, ImageRequest, LibraryItem } from '/@/shared/types/domain-types';

const artistImageApi = isElectron() ? window.api.artistImage : null;
const ARTIST_IMAGE_CACHE_MS = 1000 * 60 * 60 * 24;

const isArtistLibraryItem = (itemType?: LibraryItem) =>
    itemType === LibraryItem.ALBUM_ARTIST || itemType === LibraryItem.ARTIST;

const isAlbumOrSongLibraryItem = (itemType?: LibraryItem) =>
    itemType === LibraryItem.ALBUM || itemType === LibraryItem.SONG;

const isOnlineFallbackLibraryItem = (itemType?: LibraryItem) =>
    isArtistLibraryItem(itemType) || isAlbumOrSongLibraryItem(itemType);

export const getArtistNamesString = (item?: {
    albumArtistName?: null | string;
    albumArtists?: Array<{ name?: string }>;
    artistName?: null | string;
    artists?: Array<{ name?: string }>;
}): string | undefined => {
    const fromArtists = item?.artists
        ?.map((artist) => artist.name)
        .filter(Boolean)
        .join(', ');
    if (fromArtists) {
        return fromArtists;
    }

    const fromAlbumArtists = item?.albumArtists
        ?.map((artist) => artist.name)
        .filter(Boolean)
        .join(', ');
    return fromAlbumArtists || item?.artistName || item?.albumArtistName || undefined;
};

const useOnlineFallbackImageUrl = ({
    albumName,
    artistName,
    enabled,
    itemName,
    itemType,
}: {
    albumName?: null | string;
    artistName?: null | string;
    enabled: boolean;
    itemName?: null | string;
    itemType?: LibraryItem;
}) => {
    const { artistImageSources, onlineAlbumImages, onlineArtistImages } =
        useOnlineArtistImageSettings();
    const lastfmApiKey = useLastfmApiKey();
    const isArtist = isArtistLibraryItem(itemType);
    const isAlbumOrSong = isAlbumOrSongLibraryItem(itemType);

    const cleanItemName = itemName?.trim() || '';
    const cleanAlbumName = (
        albumName ||
        (itemType === LibraryItem.ALBUM ? itemName : '') ||
        ''
    ).trim();
    const cleanArtistName = (artistName || '').trim();
    const cleanTitle = (itemType === LibraryItem.SONG ? cleanItemName : '').trim();
    const hasSources = Boolean(artistImageSources?.length);
    const hasLastfmKey = Boolean(lastfmApiKey.trim());
    const sourcesKey = artistImageSources?.join(',') || '';

    const canResolve = isArtist
        ? Boolean(onlineArtistImages && cleanItemName)
        : Boolean(isAlbumOrSong && onlineAlbumImages && (cleanAlbumName || cleanTitle));

    const queryKey = isArtist
        ? queryKeys.albumArtists.onlineImage(cleanItemName.toLowerCase(), sourcesKey, hasLastfmKey)
        : queryKeys.albums.onlineImage(
              cleanArtistName.toLowerCase(),
              cleanAlbumName.toLowerCase(),
              cleanTitle.toLowerCase(),
              sourcesKey,
              hasLastfmKey,
          );

    const { data } = useQuery({
        enabled: Boolean(enabled && artistImageApi && hasSources && canResolve),
        gcTime: ARTIST_IMAGE_CACHE_MS,
        queryFn: () =>
            isArtist
                ? artistImageApi!.resolveOnlineImage({
                      artist: cleanItemName,
                      lastfmApiKey,
                      sources: artistImageSources,
                  })
                : artistImageApi!.resolveOnlineAlbumCover({
                      album: cleanAlbumName || undefined,
                      artist: cleanArtistName || undefined,
                      lastfmApiKey,
                      sources: artistImageSources,
                      title: cleanTitle || undefined,
                  }),
        queryKey,
        staleTime: ARTIST_IMAGE_CACHE_MS,
    });

    return data || undefined;
};

const getUnloaderIcon = (itemType: LibraryItem) => {
    switch (itemType) {
        case LibraryItem.ALBUM:
            return 'emptyAlbumImage';
        case LibraryItem.ALBUM_ARTIST:
            return 'emptyArtistImage';
        case LibraryItem.ARTIST:
            return 'emptyArtistImage';
        case LibraryItem.GENRE:
            return 'emptyGenreImage';
        case LibraryItem.PLAYLIST:
            return 'emptyPlaylistImage';
        case LibraryItem.SONG:
            return 'emptySongImage';
        default:
            return 'emptyImage';
    }
};

const BaseItemImage = (
    props: Omit<ImageProps, 'id' | 'src'> & {
        albumName?: null | string;
        artistName?: null | string;
        blurHash?: null | string;
        dominantColor?: null | string;
        explicitStatus?: ExplicitStatus | null;
        id?: null | string;
        itemName?: null | string;
        itemType: LibraryItem;
        serverId?: null | string;
        size?: number;
        src?: null | string;
        thumbHash?: null | string;
        type?: keyof z.infer<typeof GeneralSettingsSchema>['imageRes'];
    },
) => {
    const {
        albumName,
        artistName,
        blurHash,
        dominantColor,
        explicitStatus,
        itemName,
        onError,
        serverId,
        size,
        src,
        thumbHash,
        ...rest
    } = props;
    const { blurExplicitImages } = useGeneralSettings();
    const imagePlaceholderPriority = useImagePlaceholderPriority();
    const hashUrl = useImageHashUrl(thumbHash, blurHash, dominantColor, imagePlaceholderPriority);

    const [serverFetchFailed, setServerFetchFailed] = useState(false);

    useEffect(() => {
        setServerFetchFailed(false);
    }, [albumName, artistName, itemName, props.id, props.itemType, serverId, src]);

    const serverImageRequest = useItemImageRequest({
        id: props.id,
        imageUrl: src,
        itemType: props.itemType,
        serverId: serverId || undefined,
        size,
        type: props.type,
    });

    const imageUrl = useItemImageUrl({
        albumName,
        artistName,
        id: props.id,
        imageUrl: src,
        itemName,
        itemType: props.itemType,
        serverFetchFailed,
        serverId: serverId || undefined,
        size,
        type: props.type,
    });

    const hasFallbackMetadata = Boolean(
        (isArtistLibraryItem(props.itemType) && itemName) ||
        (isAlbumOrSongLibraryItem(props.itemType) && (albumName || itemName)),
    );

    const isUsingOnlineFallback = Boolean(
        isOnlineFallbackLibraryItem(props.itemType) &&
        (!serverImageRequest || serverFetchFailed) &&
        imageUrl,
    );

    const effectiveImageRequest = useMemo(() => {
        if (isUsingOnlineFallback && imageUrl) {
            return {
                cacheKey: imageUrl,
                url: imageUrl,
            } satisfies ImageRequest;
        }

        return serverFetchFailed ? undefined : serverImageRequest;
    }, [imageUrl, isUsingOnlineFallback, serverFetchFailed, serverImageRequest]);

    const handleImageError = (event: SyntheticEvent<HTMLImageElement, Event>) => {
        if (
            !isUsingOnlineFallback &&
            serverImageRequest &&
            !serverFetchFailed &&
            hasFallbackMetadata
        ) {
            setServerFetchFailed(true);
            return;
        }

        onError?.(event);
    };

    const isExplicit = blurExplicitImages && explicitStatus === ExplicitStatus.EXPLICIT;

    return (
        <BaseImage
            cacheResponse={isUsingOnlineFallback}
            hashUrl={hashUrl}
            imageRequest={effectiveImageRequest}
            isExplicit={isExplicit}
            onError={handleImageError}
            rejectPlaceholder={hasFallbackMetadata && !isUsingOnlineFallback}
            src={imageUrl}
            unloaderIcon={getUnloaderIcon(props.itemType)}
            {...rest}
            id={props.id || undefined}
        />
    );
};

export const ItemImage = memo(BaseItemImage);

interface UseItemImageUrlProps {
    albumName?: null | string;
    artistName?: null | string;
    id?: null | string;
    imageUrl?: null | string;
    itemName?: null | string;
    itemType: LibraryItem;
    serverFetchFailed?: boolean;
    serverId?: string;
    size?: number;
    type?: keyof z.infer<typeof GeneralSettingsSchema>['imageRes'];
    useRemoteUrl?: boolean;
}

export const useItemImageUrl = (args: UseItemImageUrlProps) => {
    const {
        albumName,
        artistName,
        id,
        imageUrl,
        itemName,
        itemType,
        serverFetchFailed,
        size,
        type,
        useRemoteUrl,
    } = args;
    const serverId = useCurrentServerId();

    const imageRes = useImageRes();
    const sizeByType: number | undefined = type ? imageRes[type] : undefined;

    const serverUrl = useMemo(() => {
        if (imageUrl) {
            return imageUrl;
        }

        if (!id) {
            return undefined;
        }

        const targetServerId = args.serverId || serverId;
        let baseUrl: string | undefined;

        if (useRemoteUrl) {
            const server = getServerById(targetServerId);
            baseUrl = server?.remoteUrl || server?.url;
        }

        return (
            api.controller.getImageUrl({
                apiClientProps: { serverId: targetServerId },
                baseUrl,
                query: { id, itemType, size: size ?? sizeByType },
            }) || undefined
        );
    }, [args.serverId, id, imageUrl, itemType, serverId, size, sizeByType, useRemoteUrl]);

    const onlineFallbackUrl = useOnlineFallbackImageUrl({
        albumName,
        artistName,
        enabled: !serverUrl || Boolean(serverFetchFailed),
        itemName,
        itemType,
    });

    if (serverFetchFailed) {
        return onlineFallbackUrl;
    }

    return serverUrl || onlineFallbackUrl;
};

export const useItemImageRequest = (args: UseItemImageUrlProps) => {
    const { id, imageUrl, itemType, size, type, useRemoteUrl } = args;
    const serverId = useCurrentServerId();

    const imageRes = useImageRes();
    const sizeByType: number | undefined = type ? imageRes[type] : undefined;

    return useMemo(() => {
        if (imageUrl) {
            return {
                cacheKey: imageUrl,
                url: imageUrl,
            } satisfies ImageRequest;
        }

        if (!id) {
            return undefined;
        }

        const targetServerId = args.serverId || serverId;
        let baseUrl: string | undefined;

        if (useRemoteUrl) {
            const server = getServerById(targetServerId);
            baseUrl = server?.remoteUrl || server?.url;
        }

        return (
            api.controller.getImageRequest({
                apiClientProps: { serverId: targetServerId },
                baseUrl,
                query: { id, itemType, size: size ?? sizeByType },
            }) || undefined
        );
    }, [args.serverId, id, imageUrl, itemType, serverId, size, sizeByType, useRemoteUrl]);
};

export function getItemImageRequest(args: UseItemImageUrlProps) {
    const { id, imageUrl, itemType, size, type, useRemoteUrl } = args;
    const authStore = useAuthStore.getState();
    const currentServerId = authStore.currentServer?.id;
    const serverId = (args.serverId || currentServerId) as string;

    const imageRes = useSettingsStore.getState().general.imageRes;
    const sizeByType: number | undefined = type ? imageRes[type] : undefined;

    if (imageUrl) {
        return {
            cacheKey: imageUrl,
            url: imageUrl,
        } satisfies ImageRequest;
    }

    if (!id) {
        return undefined;
    }

    let baseUrl: string | undefined;

    if (useRemoteUrl) {
        const server = getServerById(serverId);
        baseUrl = server?.remoteUrl || server?.url;
    }

    return (
        api.controller.getImageRequest({
            apiClientProps: { serverId },
            baseUrl,
            query: { id, itemType, size: size ?? sizeByType },
        }) || undefined
    );
}

export function getItemImageUrl(args: UseItemImageUrlProps) {
    const { id, imageUrl, itemType, size, type, useRemoteUrl } = args;
    const authStore = useAuthStore.getState();
    const currentServerId = authStore.currentServer?.id;
    const serverId = (args.serverId || currentServerId) as string;

    const imageRes = useSettingsStore.getState().general.imageRes;
    const sizeByType: number | undefined = type ? imageRes[type] : undefined;

    if (imageUrl) {
        return imageUrl;
    }

    if (!id) {
        return undefined;
    }

    let baseUrl: string | undefined;

    if (useRemoteUrl) {
        const server = getServerById(serverId);
        baseUrl = server?.remoteUrl || server?.url;
    }

    return (
        api.controller.getImageUrl({
            apiClientProps: { serverId },
            baseUrl,
            query: { id, itemType, size: size ?? sizeByType },
        }) || undefined
    );
}
