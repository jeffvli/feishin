import type { ImageRequestLoader } from '/@/shared/components/image/use-native-image';

const MAX_REQUESTS = 4;
const waiting = new Set<() => void>();
let active = 0;

interface PendingImage {
    blob: Promise<Blob>;
    controller: AbortController;
    users: number;
}

const images = new Map<string, PendingImage>();

/** Share the transfer, not the object URL. Each image revokes its own URL on unmount. */
export const loadStackImage: ImageRequestLoader = async (key, signal, fetchImage) => {
    signal.throwIfAborted();
    let pending = images.get(key);
    if (!pending) {
        const controller = new AbortController();
        const blob = runStackRequest(controller.signal, async () => {
            const response = await fetchImage(controller.signal);
            return response.blob();
        });
        pending = { blob, controller, users: 0 };
        images.set(key, pending);
    }

    const transfer = pending;
    transfer.users++;
    const release = () => {
        if (--transfer.users === 0) {
            images.delete(key);
            if (signal.aborted) transfer.controller.abort();
        }
    };
    signal.addEventListener('abort', release, { once: true });
    try {
        const blob = await transfer.blob;
        signal.throwIfAborted();
        return blob;
    } finally {
        if (!signal.aborted) {
            signal.removeEventListener('abort', release);
            release();
        }
    }
};

/** Navidrome 0.64+ marks unresolved placeholders as no-store without validators, even on HTTP 200. */
export const loadUnresolvedCover: ImageRequestLoader = (key, signal, fetchImage) =>
    loadStackImage(key, signal, async (sharedSignal) => {
        const response = await fetchImage(sharedSignal);
        const { headers } = response;
        if (
            headers.get('cache-control') === 'no-store' &&
            !headers.has('etag') &&
            !headers.has('last-modified')
        ) {
            await response.body?.cancel();
            throw new Error('Navidrome returned a placeholder');
        }
        return response;
    });

/** Bound combined metadata, validation and image traffic, dropping offscreen work before dispatch. */
export async function runStackRequest<T>(
    signal: AbortSignal,
    request: () => Promise<T>,
): Promise<T> {
    if (active < MAX_REQUESTS) {
        active++;
    } else {
        signal.throwIfAborted();
        const { promise, reject, resolve } = Promise.withResolvers<void>();
        const start = () => {
            waiting.delete(start);
            signal.removeEventListener('abort', cancel);
            resolve();
        };
        const cancel = () => {
            waiting.delete(start);
            reject(signal.reason);
        };
        waiting.add(start);
        signal.addEventListener('abort', cancel, { once: true });
        await promise;
    }

    try {
        signal.throwIfAborted();
        return await request();
    } finally {
        // Hand the slot directly to the next waiter, even if the request failed.
        const next = waiting.values().next().value;
        if (next) {
            next();
        } else {
            active--;
        }
    }
}
