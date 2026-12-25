import { isAxiosError } from 'axios';

export type HttpStatusError = Error & { status?: number };

export const httpStatusError = (message: string, status: number): HttpStatusError => {
    const error = new Error(message) as HttpStatusError;
    error.status = status;
    return error;
};

export const throwIfHttpNotOk = (
    message: string,
    status: number | undefined,
    okStatus = 200,
): void => {
    if (status !== okStatus) {
        throw httpStatusError(message, status ?? 503);
    }
};

export const getHttpStatus = (error: unknown): number | undefined => {
    if (error && typeof error === 'object') {
        const candidate = error as { response?: { status?: unknown }; status?: unknown };
        if (typeof candidate.status === 'number') {
            return candidate.status;
        }
        if (typeof candidate.response?.status === 'number') {
            return candidate.response.status;
        }
    }

    if (isAxiosError(error) && typeof error.response?.status === 'number') {
        return error.response.status;
    }

    return undefined;
};

export const isForbiddenAuthError = (error: unknown): boolean => {
    const status = getHttpStatus(error);
    if (status === 401 || status === 403) {
        return true;
    }

    const message =
        error instanceof Error && typeof error.message === 'string'
            ? error.message.toLowerCase()
            : '';

    return (
        message.includes('forbidden') ||
        message.includes('unauthorized') ||
        message.includes('authentication failed')
    );
};

export const isTransientAuthError = (error: unknown): boolean => {
    const status = getHttpStatus(error);
    if (status !== undefined) {
        if (status === 401 || status === 403) {
            return false;
        }

        return status >= 500 || status === 429;
    }

    const message =
        error instanceof Error && typeof error.message === 'string'
            ? (error.message as string).toLowerCase()
            : null;

    if (message?.includes('network') || message?.includes('timeout')) {
        return true;
    }

    return (
        isAxiosError(error) &&
        (error.code === 'ERR_NETWORK' ||
            error.code === 'ECONNABORTED' ||
            error.code === 'ETIMEDOUT' ||
            (typeof navigator !== 'undefined' && !navigator.onLine))
    );
};

/** Saved passwords are cleared only on explicit auth rejection, not transient outages. */
export const shouldClearSavedPasswordOnAuthFailure = (error: unknown): boolean =>
    isForbiddenAuthError(error) && !isTransientAuthError(error);
