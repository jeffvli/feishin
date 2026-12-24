import { app } from 'electron';

import log from '/@/main/logger';

const mbidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
let lastSearchAt = 0;
let cached: undefined | { key: string; result: Promise<string | undefined> };

const findCoverArt = async (mbid: string, album: string, artist: string) => {
    const signal = AbortSignal.timeout(5000);
    let path: string;

    if (mbidPattern.test(mbid)) {
        path = `release/${mbid}`;
    } else {
        lastSearchAt = Date.now();
        const quote = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;
        const params = new URLSearchParams({
            fmt: 'json',
            limit: '5',
            query: `releasegroup:${quote(album)} AND artistname:${quote(artist)}`,
        });
        const response = await fetch(`https://musicbrainz.org/ws/2/release-group?${params}`, {
            headers: {
                'User-Agent': `Feishin/${app.getVersion()} (https://github.com/jeffvli/feishin)`,
            },
            signal,
        });
        if (!response.ok) throw new Error(`MusicBrainz HTTP ${response.status}`);

        const data = (await response.json()) as {
            'release-groups'?: {
                'artist-credit'?: { artist?: { name?: string }; name?: string }[];
                id: string;
                title: string;
            }[];
        };
        const normalize = (value?: string) => value?.normalize('NFC').trim().toLowerCase();
        const match = data['release-groups']?.find(
            (group) =>
                mbidPattern.test(group.id) &&
                normalize(group.title) === normalize(album) &&
                group['artist-credit']?.some(
                    (credit) =>
                        normalize(credit.name) === normalize(artist) ||
                        normalize(credit.artist?.name) === normalize(artist),
                ),
        );
        if (!match) return;
        path = `release-group/${match.id}`;
    }

    const url = `https://coverartarchive.org/${path}/front-250`;
    const response = await fetch(url, { redirect: 'manual', signal });
    await response.body?.cancel();
    if (response.status === 404) return;
    if (response.ok || response.status === 307) return url;
    throw new Error(`Cover Art Archive HTTP ${response.status}`);
};

export const getCoverArt = (mbid: string, album: string, artist: string) => {
    if (
        typeof mbid !== 'string' ||
        typeof album !== 'string' ||
        typeof artist !== 'string' ||
        album.length > 512 ||
        artist.length > 512
    ) {
        return;
    }

    const key = JSON.stringify([mbid, album, artist]);
    if (cached?.key === key) return cached.result;
    if (!mbidPattern.test(mbid) && (!album || !artist || Date.now() - lastSearchAt < 1000)) return;

    const result = findCoverArt(mbid, album, artist).catch((error: unknown) => {
        if (cached?.result === result) cached = undefined;
        log.warn('Discord RPC cover art lookup failed', error);
        return undefined;
    });
    cached = { key, result };
    return result;
};
