import { ItemDetailListCellProps } from './types';

import { formatDateAbsolute, formatHrDateTime } from '/@/renderer/utils/format';

export const DateFavoritedColumn = ({ song }: ItemDetailListCellProps) =>
    song.userFavorite && song.starredAt ? (
        <span title={formatHrDateTime(song.starredAt)}>{formatDateAbsolute(song.starredAt)}</span>
    ) : (
        <>&nbsp;</>
    );
