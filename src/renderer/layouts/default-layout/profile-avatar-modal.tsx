import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './top-bar.module.css';

import cielAvatar from '/@/renderer/assets/ciel-avatar.png';
import { Button } from '/@/shared/components/button/button';
import { FileButton } from '/@/shared/components/file-button/file-button';
import { Group } from '/@/shared/components/group/group';
import { Modal, ModalProps } from '/@/shared/components/modal/modal';
import { Stack } from '/@/shared/components/stack/stack';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';

const avatarKey = 'ciel-profile-avatar';
const avatarTypes = ['image/jpeg', 'image/png', 'image/webp'];

export const readProfileAvatar = () => {
    try {
        return localStorage.getItem(avatarKey);
    } catch {
        return null;
    }
};

const makeAvatar = async (file: File) => {
    const bitmap = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas is unavailable');
        const side = Math.min(bitmap.height, bitmap.width);
        const x = (bitmap.width - side) / 2;
        const y = (bitmap.height - side) / 2;
        context.drawImage(bitmap, x, y, side, side, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.9);
    } finally {
        bitmap.close();
    }
};

interface ProfileAvatarModalProps {
    avatar: null | string;
    handlers: ModalProps['handlers'];
    onChange: (avatar: null | string) => void;
    opened: boolean;
}

export const ProfileAvatarModal = ({
    avatar,
    handlers,
    onChange,
    opened,
}: ProfileAvatarModalProps) => {
    const { t } = useTranslation();
    const [isSaving, setIsSaving] = useState(false);

    const handleSave = (image: null | string) => {
        try {
            if (image === null) {
                localStorage.removeItem(avatarKey);
            } else {
                localStorage.setItem(avatarKey, image);
            }
            onChange(image);
        } catch {
            toast.error({ message: t('page.topBar.profilePhotoSaveError') });
        }
    };

    const handleSelect = async (file: File | null) => {
        if (!file) return;
        if (file.size > 8 * 1024 * 1024 || !avatarTypes.includes(file.type)) {
            toast.error({ message: t('page.topBar.profilePhotoInvalid') });
            return;
        }
        setIsSaving(true);
        try {
            handleSave(await makeAvatar(file));
        } catch {
            toast.error({ message: t('page.topBar.profilePhotoInvalid') });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Modal handlers={handlers} opened={opened} title={t('page.topBar.profile')}>
            <Stack align="center" gap="md">
                <img alt="" className={styles.profilePreview} src={avatar ?? cielAvatar} />
                <Text isMuted size="sm">
                    {t('page.topBar.profilePhotoLocal')}
                </Text>
                <Group justify="center">
                    <FileButton accept={avatarTypes.join(',')} onChange={handleSelect}>
                        {(props) => (
                            <Button loading={isSaving} variant="filled" {...props}>
                                {t('page.topBar.profileChangePhoto')}
                            </Button>
                        )}
                    </FileButton>
                    {avatar && (
                        <Button
                            disabled={isSaving}
                            onClick={() => handleSave(null)}
                            variant="subtle"
                        >
                            {t('page.topBar.profileResetPhoto')}
                        </Button>
                    )}
                </Group>
            </Stack>
        </Modal>
    );
};
