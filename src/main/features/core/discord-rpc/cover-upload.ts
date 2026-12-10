import { net } from 'electron';

import log from '/@/main/logger';

const UPLOAD_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

const UGUU_UPLOAD_URL = 'https://uguu.se/upload';
const FREEIMAGE_UPLOAD_URL = 'https://freeimage.host/api/1/upload';
const FREEIMAGE_PUBLIC_API_KEY = '6d207e02198a847aa98d0a2a901485a5';
const USER_AGENT = 'Feishin/1.0';

export interface UploadCoverParams {
    bytes: Uint8Array;
    cacheKey: string;
    mimeType?: string;
}

interface CachedCoverEntry {
    uploadedAt: number;
    url: string;
}

const MIME_TO_EXTENSION: Record<string, string> = {
    'image/gif': 'gif',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
};

const coverUrlCache = new Map<string, CachedCoverEntry>();
const inFlightUploads = new Map<string, Promise<null | string>>();

const detectMimeTypeFromBytes = (bytes: Uint8Array): string | undefined => {
    if (
        bytes.length >= 4 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        return 'image/png';
    }

    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        return 'image/jpeg';
    }

    if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
        return 'image/gif';
    }

    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return 'image/webp';
    }

    return undefined;
};

const resolveImageMeta = (
    bytes: Uint8Array,
    mimeType?: string,
): { contentType: string; filename: string } => {
    const normalized = mimeType?.split(';')[0]?.trim().toLowerCase();
    const detected =
        normalized && MIME_TO_EXTENSION[normalized] ? normalized : detectMimeTypeFromBytes(bytes);
    const contentType = detected || 'image/jpeg';
    const extension = MIME_TO_EXTENSION[contentType] || 'jpg';

    return {
        contentType,
        filename: `cover.${extension}`,
    };
};

const isValidHttpUrl = (value: unknown): value is string => {
    return (
        typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'))
    );
};

const pruneCache = (now: number) => {
    for (const [key, entry] of coverUrlCache.entries()) {
        if (now - entry.uploadedAt >= CACHE_TTL_MS) {
            coverUrlCache.delete(key);
        }
    }

    while (coverUrlCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = coverUrlCache.keys().next().value;
        if (!oldestKey) {
            break;
        }
        coverUrlCache.delete(oldestKey);
    }
};

const uploadToUguu = async (bytes: Uint8Array, mimeType?: string): Promise<null | string> => {
    try {
        const { contentType, filename } = resolveImageMeta(bytes, mimeType);
        const formData = new FormData();
        formData.append('files[]', new Blob([Buffer.from(bytes)], { type: contentType }), filename);

        const response = await net.fetch(UGUU_UPLOAD_URL, {
            body: formData,
            headers: {
                'User-Agent': USER_AGENT,
            },
            method: 'POST',
            signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
        });

        if (!response.ok) {
            log.warn('Discord RPC cover upload to Uguu.se failed', { status: response.status });
            return null;
        }

        const data = (await response.json()) as { files?: Array<{ url?: unknown }> };
        const url = data?.files?.[0]?.url;

        if (!isValidHttpUrl(url)) {
            log.warn('Discord RPC cover upload to Uguu.se returned invalid URL');
            return null;
        }

        return url;
    } catch (error) {
        log.warn('Discord RPC cover upload to Uguu.se errored', {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
};

const uploadToFreeimage = async (bytes: Uint8Array, mimeType?: string): Promise<null | string> => {
    try {
        const { contentType, filename } = resolveImageMeta(bytes, mimeType);
        const formData = new FormData();
        formData.append('key', FREEIMAGE_PUBLIC_API_KEY);
        formData.append('action', 'upload');
        formData.append('format', 'json');
        formData.append('source', new Blob([Buffer.from(bytes)], { type: contentType }), filename);

        const response = await net.fetch(FREEIMAGE_UPLOAD_URL, {
            body: formData,
            headers: {
                'User-Agent': USER_AGENT,
            },
            method: 'POST',
            signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
        });

        if (!response.ok) {
            log.warn('Discord RPC cover upload to Freeimage.host failed', {
                status: response.status,
            });
            return null;
        }

        const data = (await response.json()) as { image?: { url?: unknown } };
        const url = data?.image?.url;

        if (!isValidHttpUrl(url)) {
            log.warn('Discord RPC cover upload to Freeimage.host returned invalid URL');
            return null;
        }

        return url;
    } catch (error) {
        log.warn('Discord RPC cover upload to Freeimage.host errored', {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
};

export const getCachedCoverUrl = (cacheKey: string): null | string => {
    const entry = coverUrlCache.get(cacheKey);
    if (!entry) {
        return null;
    }

    if (Date.now() - entry.uploadedAt >= CACHE_TTL_MS) {
        coverUrlCache.delete(cacheKey);
        return null;
    }

    return entry.url;
};

export const uploadCoverToTempStorage = async ({
    bytes,
    cacheKey,
    mimeType,
}: UploadCoverParams): Promise<null | string> => {
    if (!cacheKey || bytes.length === 0) {
        return null;
    }

    const cached = getCachedCoverUrl(cacheKey);
    if (cached) {
        return cached;
    }

    const existingUpload = inFlightUploads.get(cacheKey);
    if (existingUpload) {
        return existingUpload;
    }

    const uploadPromise = (async (): Promise<null | string> => {
        // Primary: Uguu.se (24h retention); fallback: Freeimage.host
        let url = await uploadToUguu(bytes, mimeType);
        if (url) {
            log.info('Discord RPC cover uploaded', { host: 'uguu.se' });
        } else {
            url = await uploadToFreeimage(bytes, mimeType);
            if (url) {
                log.info('Discord RPC cover uploaded', { host: 'freeimage.host' });
            }
        }

        if (url) {
            const now = Date.now();
            pruneCache(now);
            coverUrlCache.set(cacheKey, {
                uploadedAt: now,
                url,
            });
        }

        return url;
    })().finally(() => {
        inFlightUploads.delete(cacheKey);
    });

    inFlightUploads.set(cacheKey, uploadPromise);
    return uploadPromise;
};
