import { blurHashToRgba } from '/@/shared/utils/blurhash';
import { thumbHashToRgba } from '/@/shared/utils/thumbhash';

export const IMAGE_PLACEHOLDER_PRIORITIES = [
    'blurhash',
    'dominantColor',
    'off',
    'thumbhash',
] as const;

export interface ImageHashSource {
    blurHash?: null | string;
    dominantColor?: null | string;
    thumbHash?: null | string;
}

export type ImagePlaceholderPriority = (typeof IMAGE_PLACEHOLDER_PRIORITIES)[number];

type PlaceholderSource = Exclude<ImagePlaceholderPriority, 'off'>;

const PRIORITY_FALLBACK_ORDER: Record<ImagePlaceholderPriority, readonly PlaceholderSource[]> = {
    blurhash: ['blurhash', 'thumbhash', 'dominantColor'],
    dominantColor: ['dominantColor', 'thumbhash', 'blurhash'],
    off: [],
    thumbhash: ['thumbhash', 'blurhash', 'dominantColor'],
};

// Each entry holds at most 32 x 32 RGBA pixels (4 KiB). Evict in insertion order.
const CACHE_CAP = 5000;
const BLUR_HASH_SIZE = 32;
const pixelCache = new Map<string, ImageData>();

/** Return shared pixels for a canvas, a CSS color, or no placeholder. */
export function decodeImageHash(
    image: ImageHashSource | null | undefined,
    priority: ImagePlaceholderPriority,
): ImageData | null | string {
    if (!image) return null;

    for (const source of PRIORITY_FALLBACK_ORDER[priority]) {
        if (source === 'dominantColor') {
            if (image.dominantColor) return image.dominantColor;
            continue;
        }

        const hash = source === 'thumbhash' ? image.thumbHash : image.blurHash;
        if (!hash) continue;

        const key = `${source}:${hash}`;
        const cached = pixelCache.get(key);
        if (cached) return cached;

        const pixels = decodePixels(source, hash);
        if (!pixels) continue;

        if (pixelCache.size >= CACHE_CAP) {
            const oldest = pixelCache.keys().next().value;
            if (oldest !== undefined) pixelCache.delete(oldest);
        }
        pixelCache.set(key, pixels);
        return pixels;
    }

    return null;
}

function decodePixels(source: 'blurhash' | 'thumbhash', hash: string): ImageData | null {
    if (source === 'blurhash') {
        if (hash.length < 6) return null;
        const pixels = blurHashToRgba(hash, BLUR_HASH_SIZE, BLUR_HASH_SIZE);
        return new ImageData(pixels, BLUR_HASH_SIZE);
    }

    try {
        const { height, rgba, width } = thumbHashToRgba(hash);
        if (!width || !height) return null;

        // Reuse the decoder's buffer without copying or rounding the pixels again.
        return new ImageData(new Uint8ClampedArray(rgba.buffer), width, height);
    } catch (error) {
        if (error instanceof DOMException && error.name === 'InvalidCharacterError') return null;
        throw error;
    }
}
