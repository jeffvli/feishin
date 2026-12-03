import { z } from 'zod';

import { api } from '/@/renderer/api';
import { logger } from '/@/renderer/utils/logger';
import { InternetRadioStation, ServerListItem, ServerType } from '/@/shared/types/domain-types';

const ExportedRadioStationSchema = z.object({
    homepageUrl: z.string().nullish(),
    name: z.string().min(1),
    streamUrl: z.string().min(1),
});

export const RadioStationsFileSchema = z.object({
    server: z.object({
        name: z.string(),
        type: z.nativeEnum(ServerType),
        url: z.string(),
    }),
    stations: z.array(ExportedRadioStationSchema),
    version: z.literal(1),
});

export type ExportedRadioStation = z.infer<typeof ExportedRadioStationSchema>;
export type RadioStationsFile = z.infer<typeof RadioStationsFileSchema>;

const normalizeUrl = (url: string) => url.trim().replace(/\/+$/, '');

const toExportedStation = (station: InternetRadioStation): ExportedRadioStation => ({
    homepageUrl: station.homepageUrl,
    name: station.name,
    streamUrl: station.streamUrl,
});

// Stations are read through the API, so this works for servers that keep them remotely
// (Navidrome, Subsonic) and for Jellyfin, where Feishin keeps them locally
export const exportRadioStations = async (server: ServerListItem): Promise<RadioStationsFile> => {
    const stations = await api.controller.getInternetRadioStations({
        apiClientProps: { serverId: server.id },
    });

    return {
        server: { name: server.name, type: server.type, url: server.url },
        stations: (stations || []).map(toExportedStation),
        version: 1,
    };
};

export const downloadRadioStationsFile = (file: RadioStationsFile) => {
    const blob = new File([JSON.stringify(file, null, 2)], 'feishin-radio-stations.json', {
        type: 'application/json',
    });

    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = blob.name;
    link.click();

    URL.revokeObjectURL(url);
};

export const importRadioStations = async (
    server: ServerListItem,
    stations: ExportedRadioStation[],
) => {
    const existing = await api.controller.getInternetRadioStations({
        apiClientProps: { serverId: server.id },
    });

    const knownUrls = new Set((existing || []).map((s) => normalizeUrl(s.streamUrl)));
    const result = { added: 0, failed: 0, skipped: 0 };

    for (const station of stations) {
        const key = normalizeUrl(station.streamUrl);

        if (knownUrls.has(key)) {
            result.skipped += 1;
            continue;
        }

        try {
            await api.controller.createInternetRadioStation({
                apiClientProps: { serverId: server.id },
                body: {
                    homepageUrl: station.homepageUrl || undefined,
                    name: station.name,
                    streamUrl: station.streamUrl,
                },
            });
            knownUrls.add(key);
            result.added += 1;
        } catch (error) {
            logger.error('Could not import radio station', { error, name: station.name });
            result.failed += 1;
        }
    }

    return result;
};
