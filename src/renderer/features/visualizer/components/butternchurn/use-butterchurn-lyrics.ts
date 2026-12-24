import { useQuery } from '@tanstack/react-query';
import { MutableRefObject, useEffect, useMemo } from 'react';

import {
    computeSelectedFromResult,
    getDisplayOffset,
    lyricsQueries,
} from '/@/renderer/features/lyrics/api/lyrics-api';
import { useIsRadioActive } from '/@/renderer/features/radio/hooks/use-radio-player';
import { useLyricsSettings, usePlayerSong, useSettingsStore } from '/@/renderer/store';
import { useTimestampStoreBase } from '/@/renderer/store/timestamp.store';
import { SynchronizedLyrics } from '/@/shared/types/domain-types';

export type ButterchurnLyricsMode = 'flyIn' | 'off' | 'stamp';

const FLY_IN_SECONDS = 1.7;
const POLL_MS = 50;

// Draws the lyric line into butterchurn's title text texture (the same texture
// MilkDrop uses for song titles). Butterchurn then stamps that texture into the
// feedback buffer once, so the preset's warp/zoom/decay moves the pixels from there.
const drawLyricTexture = (titleText: any, text: string, size: number) => {
    const { context2D: ctx, gl, texsizeX: w, texsizeY: h } = titleText;
    if (!ctx || !gl || !w || !h) return false;

    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';

    const maxWidth = w * 0.9;
    const words = text.split(/\s+/).filter(Boolean);
    let fontSize = Math.max(8, Math.floor((w / 18) * size));
    let lines: string[] = [];

    // Wrap to at most 3 lines, shrinking the font if the line is very long
    for (;;) {
        ctx.font = `bold ${fontSize}px "Segoe UI", system-ui, sans-serif`;
        lines = [];
        let current = '';
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (current && ctx.measureText(candidate).width > maxWidth) {
                lines.push(current);
                current = word;
            } else {
                current = candidate;
            }
        }
        if (current) lines.push(current);
        if (lines.length <= 3 || fontSize <= 8) break;
        fontSize = Math.max(8, Math.floor(fontSize * 0.85));
    }

    const lineHeight = fontSize * 1.15;
    const top = h / 2 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, i) => ctx.fillText(line, w / 2, top + i * lineHeight, maxWidth));

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, titleText.textTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, titleText.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);

    return true;
};

const launchLyric = (visualizer: any, text: string, mode: ButterchurnLyricsMode, size: number) => {
    const renderer = visualizer?.renderer;
    const titleText = renderer?.titleText;

    if (!renderer || !titleText || !drawLyricTexture(titleText, text, size)) {
        visualizer?.launchSongTitleAnim?.(text);
        return;
    }

    // flyIn: the classic MilkDrop title fly-in, stamped into the feedback buffer at the end.
    // stamp: start the animation just before its end, so the text is stamped on the next frame.
    renderer.supertext = {
        duration: FLY_IN_SECONDS,
        startTime: mode === 'stamp' ? renderer.time - FLY_IN_SECONDS + 0.001 : renderer.time,
    };
};

export const useButterchurnLyrics = (
    visualizerRef: MutableRefObject<any>,
    isVisualizerReady: boolean,
) => {
    const mode = useSettingsStore((s) => s.visualizer.butterchurn.lyricsMode) ?? 'off';
    const size = useSettingsStore((s) => s.visualizer.butterchurn.lyricsSize) ?? 1;
    const currentSong = usePlayerSong();
    const isRadioActive = useIsRadioActive();
    const { delayMs, preferLocalLyrics } = useLyricsSettings();

    const enabled =
        mode !== 'off' && !isRadioActive && !!currentSong?.id && !!currentSong?._serverId;

    const { data } = useQuery(
        lyricsQueries.songLyrics(
            {
                options: { enabled },
                query: { songId: currentSong?.id || '' },
                serverId: currentSong?._serverId || '',
            },
            currentSong,
        ),
    );

    const { lines, offsetMs } = useMemo(() => {
        if (!data) return { lines: null, offsetMs: 0 };
        const index = data.selectedStructuredIndex;
        const { selected, selectedSynced } = computeSelectedFromResult(
            data,
            preferLocalLyrics,
            index,
        );
        if (!selectedSynced || !selected || !Array.isArray(selected.lyrics)) {
            return { lines: null, offsetMs: 0 };
        }
        return {
            lines: selected.lyrics as SynchronizedLyrics,
            offsetMs: getDisplayOffset(selected, data.selectedOffsetMs, index, data.local, delayMs),
        };
    }, [data, delayMs, preferLocalLyrics]);

    useEffect(() => {
        if (!enabled || !isVisualizerReady || !lines?.length) return;

        let lastIndex = -2;

        const interval = setInterval(() => {
            const visualizer = visualizerRef.current;
            if (!visualizer) return;

            const timeMs = useTimestampStoreBase.getState().timestamp * 1000 + offsetMs;
            let index = -1;
            for (let i = 0; i < lines.length && lines[i].startMs <= timeMs; i++) index = i;

            if (index === lastIndex) return;
            lastIndex = index;

            const text = index >= 0 ? lines[index].text.trim() : '';
            if (text) launchLyric(visualizer, text, mode, size);
        }, POLL_MS);

        return () => clearInterval(interval);
    }, [enabled, isVisualizerReady, lines, offsetMs, mode, size, visualizerRef]);
};
