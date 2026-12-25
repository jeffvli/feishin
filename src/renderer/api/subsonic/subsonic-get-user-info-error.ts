import { httpStatusError } from '/@/renderer/utils/http-status-error';

export const throwIfGetUserResponseNotOk = (status: number | undefined): void => {
    if (status !== 200) {
        throw httpStatusError('Failed to get user info', status ?? 503);
    }
};
