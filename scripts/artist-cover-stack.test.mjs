import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    loadStackImage,
    loadUnresolvedCover,
    runStackRequest,
} from '../src/renderer/features/artists/api/stack-requests.ts';

test('shared artwork survives one card leaving and releases the blob after delivery', async () => {
    const first = new AbortController();
    const second = new AbortController();
    const leaving = loadStackImage('shared', first.signal, async (signal) => {
        await Promise.resolve();
        signal.throwIfAborted();
        return new Response('cover');
    });
    const visible = loadStackImage('shared', second.signal, async () => new Response('duplicate'));
    first.abort();
    await assert.rejects(leaving, { name: 'AbortError' });
    assert.equal(await (await visible).text(), 'cover');
    const fresh = await loadStackImage('shared', second.signal, async () => new Response('new'));
    assert.equal(await fresh.text(), 'new');
});

test('leaving the viewport drops queued requests and frees failed slots', async () => {
    const controller = new AbortController();
    const queued = new AbortController();
    const blocked = Promise.withResolvers();
    const started = [];
    const active = Array.from({ length: 4 }, () =>
        runStackRequest(controller.signal, () => blocked.promise),
    );
    const leaving = runStackRequest(queued.signal, async () => started.push('offscreen'));
    const next = runStackRequest(controller.signal, async () => started.push('visible'));
    queued.abort();
    await assert.rejects(leaving, { name: 'AbortError' });
    assert.deepEqual(started, []);
    blocked.reject(new Error('unavailable'));
    await Promise.allSettled(active);
    await next;
    assert.deepEqual(started, ['visible']);
});

test('unresolved artwork distinguishes HTTP 200 placeholders from real uncached covers', async () => {
    const { signal } = new AbortController();
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    await assert.rejects(
        loadUnresolvedCover('artist', signal, async () => new Response('empty', { headers })),
        /placeholder/,
    );
    headers.set('Last-Modified', 'Tue, 01 Jan 2019 00:00:00 GMT');
    const cover = await loadUnresolvedCover(
        'artist',
        signal,
        async () => new Response('image', { headers }),
    );
    assert.equal(await cover.text(), 'image');
});
