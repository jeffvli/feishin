import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '/@/renderer/api/query-keys';
import {
    importRadioStations,
    RadioStationsFile,
    RadioStationsFileSchema,
} from '/@/renderer/features/radio/utils/radio-export';
import { useCurrentServer } from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { DragDropZone } from '/@/shared/components/drag-drop-zone/drag-drop-zone';
import { Group } from '/@/shared/components/group/group';
import { closeAllModals } from '/@/shared/components/modal/modal';
import { ModalButton } from '/@/shared/components/modal/model-shared';
import { Stack } from '/@/shared/components/stack/stack';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';

const parseFile = (contents: string): null | RadioStationsFile => {
    try {
        const result = RadioStationsFileSchema.safeParse(JSON.parse(contents));
        return result.success ? result.data : null;
    } catch {
        return null;
    }
};

export const ImportRadioStationsModal = () => {
    const { t } = useTranslation();
    const server = useCurrentServer();
    const queryClient = useQueryClient();

    const [file, setFile] = useState<null | RadioStationsFile>(null);
    const [isImporting, setIsImporting] = useState(false);

    const validateItem = useCallback(
        (contents: string) =>
            parseFile(contents)
                ? { isValid: true }
                : { error: t('form.importRadioStations.error_invalidFile'), isValid: false },
        [t],
    );

    const onItemSelected = useCallback((contents: string) => {
        setFile(parseFile(contents));
    }, []);

    const handleImport = async () => {
        if (!server || !file) return;

        setIsImporting(true);

        try {
            const result = await importRadioStations(server, file.stations);

            await queryClient.invalidateQueries({
                exact: false,
                queryKey: queryKeys.radio.list(server.id),
            });

            closeAllModals();

            const message = t('form.importRadioStations.result', {
                added: result.added,
                skipped: result.skipped,
            });

            if (result.failed > 0) {
                toast.warn({
                    message: `${message} ${t('form.importRadioStations.result_failed', { failed: result.failed })}`,
                });
            } else {
                toast.success({ message });
            }
        } catch (error) {
            logger.error('Could not read radio stations for import', { error });
            toast.error({
                message: t('form.importRadioStations.error', { server: server.name }),
            });
        } finally {
            setIsImporting(false);
        }
    };

    if (!file) {
        return (
            <Stack gap="md">
                <Text isMuted size="sm">
                    {t('form.importRadioStations.description', { server: server?.name })}
                </Text>
                <DragDropZone
                    icon="fileJson"
                    onItemSelected={onItemSelected}
                    validateItem={validateItem}
                />
            </Stack>
        );
    }

    if (file.stations.length === 0) {
        return (
            <Stack gap="md">
                <Text>{t('form.importRadioStations.empty')}</Text>
                <Group justify="flex-end">
                    <ModalButton onClick={() => closeAllModals()} variant="subtle">
                        {t('common.close')}
                    </ModalButton>
                </Group>
            </Stack>
        );
    }

    return (
        <Stack gap="md">
            <Text isMuted size="sm">
                {t('form.importRadioStations.confirm', {
                    server: server?.name,
                    source: file.server.name,
                    stations: t('entity.radioStationWithCount', { count: file.stations.length }),
                })}
            </Text>
            <Group justify="flex-end">
                <ModalButton onClick={() => closeAllModals()} variant="subtle">
                    {t('common.cancel')}
                </ModalButton>
                <ModalButton loading={isImporting} onClick={handleImport} variant="filled">
                    {t('form.importRadioStations.submit')}
                </ModalButton>
            </Group>
        </Stack>
    );
};
