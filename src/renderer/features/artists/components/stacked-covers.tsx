import clsx from 'clsx';
import { CSSProperties, useState } from 'react';

import styles from './stacked-covers.module.css';

import { ItemImage } from '/@/renderer/components/item-image/item-image';
import { MAX_CANDIDATES } from '/@/renderer/features/artists/api/stack-albums';
import {
    loadStackImage,
    loadUnresolvedCover,
} from '/@/renderer/features/artists/api/stack-requests';
import { StackArtist, useArtistAlbumStack } from '/@/renderer/hooks/use-artist-album-stack';
import {
    ArtistCoverStackDisplayFit,
    ArtistCoverStackStyle,
    useAuthStore,
    useGeneralSettings,
} from '/@/renderer/store';
import { hasFeature } from '/@/shared/api/utils';
import { useDebouncedValue } from '/@/shared/hooks/use-debounced-value';
import { useInViewport } from '/@/shared/hooks/use-in-viewport';
import {
    Album,
    ExplicitStatus,
    LibraryItem,
    ServerListItemWithCredential,
    ServerType,
} from '/@/shared/types/domain-types';
import { ServerFeature } from '/@/shared/types/features-types';
import { decodeImageHashDataUrl } from '/@/shared/utils/image-hash';

const SCROLL_DELAY_MS = 100;
const DEFAULT_COVER_SIZE = 85;

interface ArtistImageProps {
    albums?: Album[];
    artist: StackArtist;
    className?: string;
    isRound?: boolean;
    type: 'header' | 'itemCard' | 'table';
}

/** Mount queries only for settled, visible artists, including inside virtualized lists. */
export function ArtistImage(props: ArtistImageProps) {
    const { inViewport, ref } = useInViewport<HTMLDivElement>();
    const { artist, className, type } = props;
    const server = useAuthStore((state) =>
        artist._serverId && artist._serverId !== 'unknown'
            ? state.serverList[artist._serverId]
            : state.currentServer,
    );
    const [visibleId] = useDebouncedValue(inViewport ? artist.id : undefined, SCROLL_DELAY_MS, {
        waitForInitial: true,
    });

    return (
        <div className={className || styles.imageSlot} ref={ref}>
            {server && inViewport && (type === 'header' || visibleId === artist.id) && (
                <VisibleArtistImage
                    key={`${server.id}:${artist.id}:${artist.imageId}:${artist.imageUrl}`}
                    server={server}
                    {...props}
                />
            )}
        </div>
    );
}

function VisibleArtistImage({
    albums,
    artist,
    isRound,
    server,
    type,
}: ArtistImageProps & { server: ServerListItemWithCredential }) {
    const settings = useGeneralSettings();
    const [artistFailed, setArtistFailed] = useState(false);
    const [failedAlbums, setFailedAlbums] = useState<string[]>([]);
    const style = settings.artistCoverStackStyle;
    const spun = style === ArtistCoverStackStyle.SPUN;
    const { fitment, overfitSize = DEFAULT_COVER_SIZE } =
        settings.artistCoverStackStyleSettings[style] ?? {};
    const horizontal = settings.artistCoverStackStaggerWidth;
    const vertical = settings.artistCoverStackStaggerHeight;
    // Rotating concentric circles or stacking with zero offsets hides every rear cover.
    const single = spun ? isRound : !horizontal && !vertical;
    const maxAlbums = single
        ? 1
        : Math.max(1, Math.min(MAX_CANDIDATES, Math.trunc(settings.artistCoverStackSize)));
    const covers = useArtistAlbumStack({
        albums,
        artist,
        failedAlbums,
        maxAlbums,
        preferArtistCover: settings.artistCoverStackPreferArtistCover && !artistFailed,
        server,
        sortBy: settings.artistCoverStackSortBy,
        sortOrder: settings.artistCoverStackSortOrder,
    });

    if (!covers) {
        return null;
    }

    const checkUnresolved =
        server.type === ServerType.NAVIDROME && hasFeature(server, ServerFeature.ARTWORK_METADATA);
    if (!covers.length) {
        return (
            <ItemImage
                blurHash={artist.blurHash}
                containerClassName={isRound ? styles.round : undefined}
                dominantColor={artist.dominantColor}
                enableViewport={false}
                fetchPriority={type === 'header' ? 'high' : 'low'}
                id={artistFailed ? null : artist.imageId}
                imageLoader={
                    checkUnresolved && !artist.hasCoverArt && !artist.imageUrl
                        ? loadUnresolvedCover
                        : loadStackImage
                }
                itemType={LibraryItem.ALBUM_ARTIST}
                onError={() => setArtistFailed(true)}
                serverId={server.id}
                src={artistFailed ? null : artist.imageUrl}
                thumbHash={artist.thumbHash}
                type={type}
            />
        );
    }

    const count = fitment === ArtistCoverStackDisplayFit.UNDERFIT ? maxAlbums : covers.length;
    const steps = count - 1;
    const rotation = settings.artistCoverStackSpunRotation;
    const overfit = fitment === ArtistCoverStackDisplayFit.OVERFIT;
    const maxOffset = steps ? 90 / steps : 0;
    const offsetX = Math.min(horizontal, maxOffset);
    const offsetY = Math.min(vertical, maxOffset);
    let width = overfitSize;
    let height = overfitSize;
    if (!overfit && spun) {
        const angle = (steps * rotation * Math.PI) / 180;
        width = DEFAULT_COVER_SIZE / (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
        height = width;
    } else if (!overfit) {
        width = 100 - steps * offsetX;
        height = 100 - steps * offsetY;
    }

    return (
        <div className={styles.stackedContainer}>
            {covers.map((album, index) => {
                const layer = covers.length - 1 - index;
                const layout: CSSProperties = spun
                    ? {
                          transform: `rotate(-${index * rotation}deg)`,
                      }
                    : {
                          left: `${layer * offsetX}%`,
                          top: `${layer * offsetY}%`,
                      };
                const explicit =
                    settings.blurExplicitImages && album.explicitStatus === ExplicitStatus.EXPLICIT;
                const preview =
                    index > 0 && !explicit && (album.thumbHash || album.blurHash)
                        ? decodeImageHashDataUrl(
                              album.thumbHash,
                              album.blurHash,
                              null,
                              settings.imagePlaceholderPriority,
                          )
                        : null;

                return (
                    <div
                        className={clsx(styles.albumCover, { [styles.round]: isRound })}
                        key={album.id}
                        style={{
                            ...layout,
                            backgroundImage: preview ? `url(${preview})` : undefined,
                            height: `${height}%`,
                            width: `${width}%`,
                            zIndex: layer,
                        }}
                    >
                        {!preview && (
                            <ItemImage
                                blurHash={album.blurHash}
                                dominantColor={album.dominantColor}
                                enableViewport={false}
                                explicitStatus={album.explicitStatus}
                                fetchPriority={type === 'header' && !index ? 'high' : 'low'}
                                id={album.imageId}
                                imageLoader={
                                    checkUnresolved && !album.hasCoverArt && !album.imageUrl
                                        ? loadUnresolvedCover
                                        : loadStackImage
                                }
                                itemType={LibraryItem.ALBUM}
                                onError={() => setFailedAlbums((failed) => [...failed, album.id])}
                                serverId={server.id}
                                src={album.imageUrl}
                                thumbHash={album.thumbHash}
                                type={type}
                            />
                        )}
                    </div>
                );
            })}
        </div>
    );
}
