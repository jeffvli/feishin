import { useEffect, useMemo, useRef, useState } from 'react';

import { ImageRequest } from '/@/shared/types/domain-types';

const PLACEHOLDER_SHA256_HASHES = new Set([
    // Last.fm blank star placeholder (300x300, 174s, 64s)
    '2e751fc6de153bcb0070857465fdd1622aece7604496a4ebdef69b02bac5d8c9',
    '94e1086bcb8429a86f9025a0fc016c0afa7c754ad4214f727698d67aae411f59',
    'fad5bb8e6aadc987246977682d7b85fd841fc5ff048b955df4837189beacffcf',
]);

const isPlaceholderUrl = (url: string) =>
    url.includes('2a96cbd8b46e442fc41c2b86b821562f') || url.includes('artist-placeholder');

const isWhiteStarPlaceholder = async (blob: Blob): Promise<boolean> => {
    if (
        typeof createImageBitmap !== 'function' ||
        (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined')
    ) {
        return false;
    }

    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(blob);
        // Server placeholders are square/near-square icons; skip wide banners
        if (Math.abs(bitmap.width - bitmap.height) > Math.max(bitmap.width, bitmap.height) * 0.15) {
            return false;
        }

        const size = 16;
        let ctx: CanvasRenderingContext2D | null | OffscreenCanvasRenderingContext2D = null;
        if (typeof OffscreenCanvas !== 'undefined') {
            ctx = new OffscreenCanvas(size, size).getContext('2d');
        } else {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            ctx = canvas.getContext('2d');
        }
        if (!ctx) {
            return false;
        }

        ctx.drawImage(bitmap, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const cornerIndices = [0, size - 1, (size - 1) * size, size * size - 1];
        for (const pixelIdx of cornerIndices) {
            const offset = pixelIdx * 4;
            const r = data[offset];
            const g = data[offset + 1];
            const b = data[offset + 2];
            const spread = Math.max(r, g, b) - Math.min(r, g, b);
            const avg = (r + g + b) / 3;
            if (spread > 14 || avg < 216 || avg > 246) {
                return false;
            }
        }

        let lightGrey = 0;
        let brightWhite = 0;
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const spread = Math.max(r, g, b) - Math.min(r, g, b);
            const avg = (r + g + b) / 3;
            if (spread > 14 || avg < 210) {
                return false;
            }
            if (avg >= 246) {
                brightWhite++;
            } else if (avg >= 216) {
                lightGrey++;
            }
        }

        const centerIdx = (7 * size + 7) * 4;
        const centerAvg = (data[centerIdx] + data[centerIdx + 1] + data[centerIdx + 2]) / 3;

        // Matches Last.fm white star on light grey (235 background + 255 center star) or blank light grey tile
        const isStarOverlay =
            centerAvg >= 245 && lightGrey >= 130 && brightWhite >= 10 && brightWhite <= 120;
        const isSolidLightGrey = lightGrey >= 240 && brightWhite === 0;
        return isStarOverlay || isSolidLightGrey;
    } catch {
        return false;
    } finally {
        bitmap?.close();
    }
};

const isKnownPlaceholderBlob = async (
    blob: Blob,
    rejectPlaceholder?: boolean,
): Promise<boolean> => {
    if (blob.size === 0 || (blob.type && !blob.type.startsWith('image/'))) {
        return true;
    }

    if (!rejectPlaceholder) {
        return false;
    }

    if (blob.size <= 16384 && typeof crypto !== 'undefined' && crypto.subtle) {
        try {
            const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
            const hex = Array.from(new Uint8Array(digest))
                .map((byte) => byte.toString(16).padStart(2, '0'))
                .join('');
            if (PLACEHOLDER_SHA256_HASHES.has(hex)) {
                return true;
            }
        } catch {
            // Fall through to pixel check
        }
    }

    return isWhiteStarPlaceholder(blob);
};

type FetchPriority = 'auto' | 'high' | 'low';

interface NativeImageState {
    displaySrc?: string;
    status: 'error' | 'idle' | 'loaded' | 'loading';
}

const ONLINE_IMAGE_CACHE_NAME = 'feishin-online-images-v1';

interface UseNativeImageArgs {
    cacheResponse?: boolean;
    enabled: boolean;
    fetchPriority?: FetchPriority;
    onFetchError?: () => void;
    rejectPlaceholder?: boolean;
    request?: ImageRequest | null;
}

export function useNativeImage({
    cacheResponse = false,
    enabled,
    fetchPriority,
    onFetchError,
    rejectPlaceholder = false,
    request,
}: UseNativeImageArgs) {
    const abortControllerRef = useRef<AbortController | null>(null);
    const loadedRequestSignatureRef = useRef<null | string>(null);
    const objectUrlRef = useRef<null | string>(null);
    const onFetchErrorRef = useRef(onFetchError);
    const cacheResponseRef = useRef(cacheResponse);
    const rejectPlaceholderRef = useRef(rejectPlaceholder);
    const [state, setState] = useState<NativeImageState>({ status: 'idle' });

    const requestSignature = useMemo(() => {
        if (!request) {
            return null;
        }

        return JSON.stringify({
            cacheKey: request.cacheKey,
            credentials: request.credentials,
            headers: request.headers,
            url: request.url,
        });
    }, [request]);

    onFetchErrorRef.current = onFetchError;
    cacheResponseRef.current = cacheResponse;
    rejectPlaceholderRef.current = rejectPlaceholder;

    useEffect(() => {
        const abortCurrentRequest = () => {
            abortControllerRef.current?.abort();
            abortControllerRef.current = null;
        };

        const revokeObjectUrl = () => {
            if (!objectUrlRef.current) {
                return;
            }

            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
            loadedRequestSignatureRef.current = null;
        };

        if (!request || !requestSignature) {
            abortCurrentRequest();
            revokeObjectUrl();
            setState({ status: 'idle' });
            return;
        }

        if (!enabled) {
            abortCurrentRequest();
            setState((currentState) =>
                currentState.displaySrc
                    ? { ...currentState, status: 'loaded' }
                    : { status: 'idle' },
            );
            return;
        }

        if (loadedRequestSignatureRef.current === requestSignature && objectUrlRef.current) {
            setState({ displaySrc: objectUrlRef.current, status: 'loaded' });
            return;
        }

        abortCurrentRequest();
        revokeObjectUrl();
        setState({ status: 'loading' });

        const abortController = new AbortController();
        abortControllerRef.current = abortController;

        void (async () => {
            try {
                const shouldCache = cacheResponseRef.current && typeof caches !== 'undefined';
                let cache: Cache | null = null;
                let response: Response | undefined;
                let fromCache = false;

                if (shouldCache) {
                    try {
                        cache = await caches.open(ONLINE_IMAGE_CACHE_NAME);
                        response = await cache.match(request.url);
                        fromCache = Boolean(response);
                    } catch {
                        cache = null;
                    }
                }

                if (!response) {
                    const init = {
                        credentials: request.credentials,
                        headers: request.headers,
                        signal: abortController.signal,
                    } as RequestInit & { priority?: FetchPriority };

                    if (fetchPriority) {
                        init.priority = fetchPriority;
                    }

                    response = await fetch(request.url, init);
                }

                if (!response.ok || isPlaceholderUrl(response.url)) {
                    if (fromCache && cache) {
                        void cache.delete(request.url).catch(() => undefined);
                    }
                    throw new Error(`Failed to load image: ${response.status}`);
                }

                const responseToCache = !fromCache && cache ? response.clone() : null;
                const blob = await response.blob();

                if (abortController.signal.aborted) {
                    return;
                }

                if (await isKnownPlaceholderBlob(blob, rejectPlaceholderRef.current)) {
                    if (fromCache && cache) {
                        void cache.delete(request.url).catch(() => undefined);
                    }
                    throw new Error('Server returned placeholder image');
                }

                if (responseToCache && cache) {
                    void cache.put(request.url, responseToCache).catch(() => undefined);
                }

                if (abortController.signal.aborted) {
                    return;
                }

                const objectUrl = URL.createObjectURL(blob);
                objectUrlRef.current = objectUrl;
                loadedRequestSignatureRef.current = requestSignature;
                setState({ displaySrc: objectUrl, status: 'loaded' });
            } catch {
                if (abortController.signal.aborted) {
                    return;
                }

                revokeObjectUrl();
                setState({ status: 'error' });
                onFetchErrorRef.current?.();
            } finally {
                if (abortControllerRef.current === abortController) {
                    abortControllerRef.current = null;
                }
            }
        })();

        return () => {
            abortController.abort();

            if (abortControllerRef.current === abortController) {
                abortControllerRef.current = null;
            }
        };
    }, [enabled, fetchPriority, request, requestSignature]);

    useEffect(() => {
        return () => {
            abortControllerRef.current?.abort();

            if (objectUrlRef.current) {
                URL.revokeObjectURL(objectUrlRef.current);
            }
        };
    }, []);

    return {
        displaySrc: state.displaySrc,
        isError: state.status === 'error',
        isLoaded: state.status === 'loaded',
        isLoading: state.status === 'loading',
    };
}
