import { ipcMain } from 'electron';
import Player from 'mpris-service';

import { getMainWindow, showMainWindow } from '/@/main/index';
import log from '/@/main/logger';
import { QueueSong } from '/@/shared/types/domain-types';
import { PlayerRepeat, PlayerStatus } from '/@/shared/types/types';

const mprisPlayer = Player({
    desktopEntry: 'org.jeffvli.feishin',
    identity: 'Feishin',
    maximumRate: 1.0,
    minimumRate: 1.0,
    name: 'Feishin',
    rate: 1.0,
    supportedInterfaces: ['player'],
    supportedMimeTypes: ['audio/mpeg', 'application/ogg'],
    supportedUriSchemes: ['file'],
});

mprisPlayer.on('quit', () => {
    process.exit();
});

const hasData = (): boolean => {
    return mprisPlayer.metadata && !!mprisPlayer.metadata['mpris:trackid'];
};

// Players push position updates periodically (e.g. 500ms for mpv). Interpolate between
// updates so MPRIS Position advances smoothly instead of stepping in coarse chunks.
const MAX_POSITION_EXTRAPOLATION_MS = 2000;
let positionUs = 0;
let positionUpdatedAt = performance.now();

const getPositionUs = (): number => {
    if (mprisPlayer.playbackStatus !== 'Playing') {
        return positionUs;
    }

    const elapsedMs = Math.min(
        Math.max(0, performance.now() - positionUpdatedAt),
        MAX_POSITION_EXTRAPOLATION_MS,
    );
    const rate =
        typeof mprisPlayer.rate === 'number' &&
        Number.isFinite(mprisPlayer.rate) &&
        mprisPlayer.rate > 0
            ? mprisPlayer.rate
            : 1.0;
    const estimatedUs = Math.round(positionUs + elapsedMs * 1000 * rate);
    const lengthUs = mprisPlayer.metadata?.['mpris:length'];

    if (typeof lengthUs === 'number' && lengthUs > 0) {
        return Math.min(estimatedUs, lengthUs);
    }

    return estimatedUs;
};

const setPositionAnchor = (timeSec: number): null | number => {
    if (typeof timeSec !== 'number' || !Number.isFinite(timeSec)) {
        return null;
    }

    positionUs = Math.max(0, Math.round(timeSec * 1e6));
    positionUpdatedAt = performance.now();
    return positionUs;
};

const setPlaybackStatus = (nextStatus: 'Paused' | 'Playing' | 'Stopped') => {
    const prevStatus = mprisPlayer.playbackStatus;
    if (nextStatus === 'Playing' && prevStatus !== 'Playing') {
        positionUpdatedAt = performance.now();
    } else if (nextStatus !== 'Playing' && prevStatus === 'Playing') {
        positionUs = getPositionUs();
        positionUpdatedAt = performance.now();
    }

    mprisPlayer.playbackStatus = nextStatus;
};

mprisPlayer.getPosition = getPositionUs;

mprisPlayer.on('stop', () => {
    getMainWindow()?.webContents.send('renderer-player-stop');
    setPlaybackStatus('Paused');
});

mprisPlayer.on('pause', () => {
    if (!hasData()) return;
    getMainWindow()?.webContents.send('renderer-player-pause');
    setPlaybackStatus('Paused');
});

mprisPlayer.on('play', () => {
    if (!hasData()) return;
    getMainWindow()?.webContents.send('renderer-player-play');
    setPlaybackStatus('Playing');
});

mprisPlayer.on('playpause', () => {
    if (!hasData()) return;
    getMainWindow()?.webContents.send('renderer-player-play-pause');
    if (mprisPlayer.playbackStatus !== 'Playing') {
        setPlaybackStatus('Playing');
    } else {
        setPlaybackStatus('Paused');
    }
});

mprisPlayer.on('next', () => {
    if (!hasData()) return;
    getMainWindow()?.webContents.send('renderer-player-next');

    if (mprisPlayer.playbackStatus !== 'Playing') {
        setPlaybackStatus('Playing');
    }
});

mprisPlayer.on('previous', () => {
    if (!hasData()) return;
    getMainWindow()?.webContents.send('renderer-player-previous');

    if (mprisPlayer.playbackStatus !== 'Playing') {
        setPlaybackStatus('Playing');
    }
});

mprisPlayer.on('volume', (vol: number) => {
    let volume = Math.round(vol * 100);

    if (volume > 100) {
        volume = 100;
    } else if (volume < 0) {
        volume = 0;
    }

    getMainWindow()?.webContents.send('request-volume', {
        volume,
    });

    mprisPlayer.volume = volume / 100;
});

mprisPlayer.on('shuffle', (event: boolean) => {
    getMainWindow()?.webContents.send('mpris-request-toggle-shuffle', { shuffle: event });
    mprisPlayer.shuffle = event;
});

mprisPlayer.on('loopStatus', (event: string) => {
    getMainWindow()?.webContents.send('mpris-request-toggle-repeat', { repeat: event });
    mprisPlayer.loopStatus = event;
});

mprisPlayer.on('position', (event: any) => {
    getMainWindow()?.webContents.send('request-position', {
        position: event.position / 1e6,
    });
});

mprisPlayer.on('seek', (event: number) => {
    getMainWindow()?.webContents.send('request-seek', {
        offset: event / 1e6,
    });
});

mprisPlayer.on('raise', () => {
    showMainWindow();
});

ipcMain.on('update-position', (_event, arg: number) => {
    setPositionAnchor(arg);
});

ipcMain.on('update-seek', (_event, arg: number) => {
    const anchoredUs = setPositionAnchor(arg);
    if (anchoredUs === null) {
        return;
    }
    mprisPlayer.seeked(anchoredUs);
});

ipcMain.on('update-volume', (_event, volume) => {
    mprisPlayer.volume = Number(volume) / 100;
});

ipcMain.on('update-playback', (_event, status: PlayerStatus) => {
    setPlaybackStatus(
        status === PlayerStatus.PLAYING
            ? 'Playing'
            : status === PlayerStatus.STOPPED
              ? 'Stopped'
              : 'Paused',
    );
});

const REPEAT_TO_MPRIS: Record<PlayerRepeat, string> = {
    [PlayerRepeat.ALL]: 'Playlist',
    [PlayerRepeat.NONE]: 'None',
    [PlayerRepeat.ONE]: 'Track',
};

ipcMain.on('update-repeat', (_event, arg: PlayerRepeat) => {
    mprisPlayer.loopStatus = REPEAT_TO_MPRIS[arg];
});

ipcMain.on('update-shuffle', (_event, shuffle: boolean) => {
    mprisPlayer.shuffle = shuffle;
});

ipcMain.on('update-lyrics', (_event, lyrics: string) => {
    mprisPlayer.metadata['xesam:asText'] = lyrics;
});

ipcMain.on(
    'update-song',
    (_event, song: QueueSong | undefined, imageUrl: null | string | undefined) => {
        try {
            if (!song?.id) {
                setPositionAnchor(0);
                mprisPlayer.metadata = {};
                return;
            }

            // If the served id is an empty string, this is a radio
            // Use a limited subset of the fields
            if (song._serverId === '') {
                // The id as passed in from use-mpris is radio- plus the radio ID
                // If there are spaces or some other characters, this causes MPRIS to error and
                // disconnect the bus. To prevent this, just use a fake track/radio
                mprisPlayer.metadata = {
                    'mpris:trackid': mprisPlayer.objectPath(`track/radio`),
                    'xesam:album': song.album || null,
                    'xesam:artist': song.artists?.length
                        ? song.artists.map((artist) => artist.name)
                        : null,
                    'xesam:title': song.name || null,
                };
                return;
            }

            mprisPlayer.metadata = {
                'mpris:artUrl': imageUrl || null,
                'mpris:length': song.duration ? Math.round((song.duration || 0) * 1e3) : null,
                // trackid has a restricted set of allowed characters allowed, specified in
                // https://dbus.freedesktop.org/doc/dbus-specification.html#message-protocol-marshaling-object-path
                'mpris:trackid': song.id
                    ? mprisPlayer.objectPath(`track/${song.id.replace(/[^A-Za-z0-9_]/g, '_')}`)
                    : '',
                'xesam:album': song.album || null,
                'xesam:albumArtist': song.albumArtists?.length
                    ? song.albumArtists.map((artist) => artist.name)
                    : null,
                'xesam:artist': song.artists?.length
                    ? song.artists.map((artist) => artist.name)
                    : null,
                'xesam:audioBpm': song.bpm,
                // Comment is a `list of strings` type
                'xesam:comment': song.comment ? [song.comment] : null,
                'xesam:contentCreated': song.releaseDate,
                'xesam:discNumber': song.discNumber ? song.discNumber : null,
                'xesam:genre': song.genres?.length
                    ? song.genres.map((genre: any) => genre.name)
                    : null,
                'xesam:lastUsed': song.lastPlayedAt,
                'xesam:title': song.name || null,
                'xesam:trackNumber': song.trackNumber ? song.trackNumber : null,
                'xesam:useCount':
                    song.playCount !== null && song.playCount !== undefined ? song.playCount : null,
                // User ratings are only on Navidrome/Subsonic and are on a scale of 1-5
                'xesam:userRating': song.userRating ? song.userRating / 5 : null,
            };
        } catch (err) {
            log.error(err);
        }
    },
);

export { mprisPlayer, setPositionAnchor };
