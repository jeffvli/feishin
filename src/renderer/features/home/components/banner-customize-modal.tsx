import { closeAllModals, openModal } from '@mantine/modals';
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './banner-customize-modal.module.css';

import {
    useAlbumCustomBanner,
    useBannerArtActions,
} from '/@/renderer/features/home/store/banner-art.store';
import { Button } from '/@/shared/components/button/button';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { Stack } from '/@/shared/components/stack/stack';
import { Switch } from '/@/shared/components/switch/switch';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';
import { Album } from '/@/shared/types/domain-types';

interface BannerCustomizeModalProps {
    album: Album;
    fallbackCoverUrl?: null | string;
}

const MAX_FILE_BYTES = 8 * 1024 * 1024;

const BannerCustomizeModalContent = ({ album, fallbackCoverUrl }: BannerCustomizeModalProps) => {
    const { t } = useTranslation();
    const existingBanner = useAlbumCustomBanner(album.id);
    const { clearAlbumBanner, setAlbumBanner, setGlobalBanner, setModalOpen } =
        useBannerArtActions();
    const [imageUrl, setImageUrl] = useState(existingBanner || '');
    const [isDirty, setIsDirty] = useState(false);
    const [applyToAll, setApplyToAll] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Hydration is async (IndexedDB). Sync persisted value into the preview when it arrives,
    // but never overwrite user edits.
    useEffect(() => {
        if (!isDirty) {
            setImageUrl(existingBanner || '');
        }
    }, [existingBanner, isDirty]);

    const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.size > MAX_FILE_BYTES) {
            toast.error({
                message: t('error.fileTooLarge', { defaultValue: 'La imagen supera los 8 MB.' }),
            });
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                setImageUrl(reader.result);
                setIsDirty(true);
            }
        };
        reader.readAsDataURL(file);
        // Allow selecting the same file again.
        e.currentTarget.value = '';
    };

    const handleSave = () => {
        const trimmed = imageUrl.trim();
        if (!trimmed) {
            clearAlbumBanner(album.id);
            toast.success({
                message: t('page.home.bannerReset'),
            });
        } else {
            // Priority: per-album custom (this save) > global > default cover.
            setAlbumBanner(album.id, trimmed);
            if (applyToAll) {
                setGlobalBanner(trimmed);
            }
            toast.success({
                message: applyToAll
                    ? t('common.saved', { defaultValue: 'Guardado para todos los slides' })
                    : t('common.saved', { defaultValue: 'Guardado' }),
            });
        }
        setModalOpen(false);
        closeAllModals();
    };

    const handleReset = () => {
        // Restores ONLY this album to default/global priority (does not touch other albums).
        clearAlbumBanner(album.id);
        setImageUrl('');
        setIsDirty(false);
        toast.success({
            message: t('page.home.bannerReset'),
        });
        setModalOpen(false);
        closeAllModals();
    };

    return (
        <Stack gap="md">
            <div>
                <Text fw={700} size="md">
                    {album.name}
                </Text>
                <Text isMuted size="sm">
                    {album.albumArtistName}
                    {album.releaseYear ? ` - ${album.releaseYear}` : ''}
                </Text>
                <Text isMuted size="xs">
                    ID: {album.id}
                </Text>
            </div>

            <div className={styles.previewBox}>
                {imageUrl ? (
                    <img alt={album.name} className={styles.previewImage} src={imageUrl} />
                ) : (
                    <div className={styles.previewFallback}>
                        {fallbackCoverUrl && (
                            <img
                                alt={album.name}
                                className={styles.previewFallbackCover}
                                src={fallbackCoverUrl}
                            />
                        )}
                    </div>
                )}
                <div className={styles.previewScrim}>
                    <Text c="var(--theme-colors-primary)" fw={700} size="xs">
                        {t('page.home.featuredAlbum')}
                    </Text>
                    <Text fw={700} size="lg" style={{ color: '#fff' }}>
                        {album.name}
                    </Text>
                </div>
            </div>

            <TextInput
                label={t('page.home.bannerImageUrl')}
                onChange={(e) => {
                    setImageUrl(e.currentTarget.value);
                    setIsDirty(true);
                }}
                placeholder="https://..."
                value={imageUrl}
            />

            <input
                accept="image/*"
                className={styles.fileInput}
                onChange={handleFileChange}
                ref={fileInputRef}
                type="file"
            />

            <Switch
                checked={applyToAll}
                description="Opcional: usa esta imagen como fondo global para slides sin personalización individual. No sobrescribe personalizaciones individuales."
                label="Aplicar a todos los slides"
                onChange={(e) => setApplyToAll(e.currentTarget.checked)}
            />

            <Group justify="space-between" wrap="wrap">
                <Group gap="xs">
                    <Button
                        leftSection={<Icon icon="uploadImage" />}
                        onClick={() => fileInputRef.current?.click()}
                        variant="default"
                    >
                        {t('page.home.bannerUpload')}
                    </Button>
                    {(existingBanner || imageUrl) && (
                        <Button onClick={handleReset} variant="subtle">
                            {t('page.home.bannerReset')}
                        </Button>
                    )}
                </Group>
                <Button onClick={handleSave} variant="filled">
                    {t('page.home.bannerSave')}
                </Button>
            </Group>
        </Stack>
    );
};

export const openBannerCustomizeModal = (
    album: Album,
    fallbackCoverUrl?: null | string,
    onClose?: () => void,
) => {
    openModal({
        children: <BannerCustomizeModalContent album={album} fallbackCoverUrl={fallbackCoverUrl} />,
        onClose,
        size: 'lg',
        title: album.name,
    });
};
