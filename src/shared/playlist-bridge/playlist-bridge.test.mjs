import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildImportPlan } from './import-plan.ts';
import { matchLibraryTrack } from './library-matcher.ts';
import { parseSpotifyPlaylistId } from './spotify-playlist-url.ts';

const playlistId = '3cEYpjA9oz9GiPac4AsH4n';
const track = {
    album: 'Sesión',
    artists: ['Artista', 'Invitada'],
    durationMs: 200000,
    title: 'Canción',
};
const candidate = { ...track, songId: 'song-a' };

test('extracts a playlist ID from an official Spotify sharing URL', () => {
    assert.equal(
        parseSpotifyPlaylistId(` https://open.spotify.com/playlist/${playlistId}/?si=abc `),
        playlistId,
    );
});

test('rejects malformed URLs, non-playlist links, credentials, and other origins', () => {
    for (const input of [
        'not a url',
        `http://open.spotify.com/playlist/${playlistId}`,
        `https://open.spotify.com.evil.test/playlist/${playlistId}`,
        `https://open.spotify.com@evil.test/playlist/${playlistId}`,
        `https://user:pass@open.spotify.com/playlist/${playlistId}`,
        `https://open.spotify.com:444/playlist/${playlistId}`,
        `https://open.spotify.com/track/${playlistId}`,
        `https://open.spotify.com/playlist/${playlistId}/extra`,
        'https://open.spotify.com/playlist/short',
    ]) {
        assert.equal(parseSpotifyPlaylistId(input), null, input);
    }
});

test('finds a unique exact match despite accents, case and artist ordering', () => {
    const result = matchLibraryTrack(track, [
        { ...candidate, album: 'SESION', artists: ['INVITADA', 'artista'], title: 'CANCION' },
        { ...candidate, songId: 'live', title: 'Canción (En vivo)' },
    ]);

    assert.equal(result.confidence, 'exact');
    assert.deepEqual(
        result.candidates.map(({ songId }) => songId),
        ['song-a', 'live'],
    );
});

test('routes alternative versions, missing guests and conflicting evidence to review', () => {
    for (const change of [
        { title: 'Canción - Remaster' },
        { artists: ['Artista'] },
        { album: 'Otro álbum' },
        { durationMs: 220000 },
    ]) {
        assert.equal(
            matchLibraryTrack(track, [{ ...candidate, ...change }]).confidence,
            'doubtful',
        );
    }
});

test('uses probable for incomplete metadata and doubtful for tied distinct songs', () => {
    assert.equal(
        matchLibraryTrack(track, [{ ...candidate, durationMs: 0 }]).confidence,
        'probable',
    );
    const tied = [{ ...candidate, songId: 'song-b' }, candidate];
    assert.equal(matchLibraryTrack(track, tied).confidence, 'doubtful');
    assert.equal(matchLibraryTrack(track, [candidate, candidate]).confidence, 'exact');
});

test('excludes unrelated artists and titles', () => {
    const result = matchLibraryTrack(track, [
        { ...candidate, artists: ['Otra artista'] },
        { ...candidate, title: 'Otra canción' },
    ]);
    assert.deepEqual(result, { candidates: [], confidence: 'absent' });
});

test('preserves order and duplicates and reports each unresolved source position', () => {
    assert.deepEqual(
        buildImportPlan([
            { songId: 'song-b', status: 'include' },
            { status: 'pending' },
            { songId: 'song-a', status: 'include' },
            { songId: 'song-b', status: 'include' },
            { status: 'skip' },
        ]),
        { pendingPositions: [1], skippedPositions: [4], songIds: ['song-b', 'song-a', 'song-b'] },
    );
});

test('can plan an empty or fully pending import', () => {
    assert.deepEqual(buildImportPlan([]), {
        pendingPositions: [],
        skippedPositions: [],
        songIds: [],
    });
    assert.deepEqual(buildImportPlan([{ status: 'pending' }]), {
        pendingPositions: [0],
        skippedPositions: [],
        songIds: [],
    });
});
