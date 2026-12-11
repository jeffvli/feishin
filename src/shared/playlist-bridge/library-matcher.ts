export interface ImportTrackMetadata {
    album: null | string;
    artists: readonly string[];
    durationMs: null | number;
    title: string;
}

export interface LibraryCandidate extends ImportTrackMetadata {
    songId: string;
}

export interface LibraryMatch {
    candidates: MatchCandidate[];
    confidence: 'absent' | 'doubtful' | 'exact' | 'probable';
}

interface MatchCandidate {
    confidence: 'doubtful' | 'exact' | 'probable';
    songId: string;
}

const confidenceRank = { doubtful: 0, exact: 2, probable: 1 };

const normalize = (value: string) =>
    value
        .normalize('NFKD')
        .toLowerCase()
        .replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

const baseTitle = (value: string) =>
    normalize(value.replace(/\s+(?:[-–]\s+.+|\([^()]+\)|\[[^[\]]+\])$/u, ''));

const artistNames = (values: readonly string[]) => new Set(values.map(normalize).filter(Boolean));

const knownDuration = (value: null | number): value is number =>
    value !== null && Number.isFinite(value) && value > 0;

/** Rates a bounded batch of candidates returned by library search. */
export const matchLibraryTrack = (
    track: ImportTrackMetadata,
    libraryCandidates: readonly LibraryCandidate[],
): LibraryMatch => {
    const title = normalize(track.title);
    const base = baseTitle(track.title);
    const artists = artistNames(track.artists);
    const album = normalize(track.album ?? '');
    const candidates = new Map<string, MatchCandidate>();

    for (const candidate of libraryCandidates) {
        const titleMatches = title === normalize(candidate.title);
        if (!title || (!titleMatches && (!base || base !== baseTitle(candidate.title)))) {
            continue;
        }

        const names = artistNames(candidate.artists);
        if (![...names].some((artist) => artists.has(artist))) {
            continue;
        }

        const allArtistsMatch =
            names.size === artists.size && [...names].every((a) => artists.has(a));
        const durationDifference =
            knownDuration(track.durationMs) && knownDuration(candidate.durationMs)
                ? Math.abs(track.durationMs - candidate.durationMs)
                : null;
        const candidateAlbum = normalize(candidate.album ?? '');
        const sameAlbum = !!album && album === candidateAlbum;
        const conflictingAlbum = !!album && !!candidateAlbum && !sameAlbum;

        let confidence: MatchCandidate['confidence'] = 'doubtful';
        if (
            titleMatches &&
            allArtistsMatch &&
            (durationDifference === null || durationDifference <= 5000)
        ) {
            if (sameAlbum && durationDifference !== null && durationDifference <= 2000) {
                confidence = 'exact';
            } else if (!conflictingAlbum) {
                confidence = 'probable';
            }
        }

        const previous = candidates.get(candidate.songId);
        if (!previous || confidenceRank[confidence] > confidenceRank[previous.confidence]) {
            candidates.set(candidate.songId, { confidence, songId: candidate.songId });
        }
    }

    const ranked = [...candidates.values()].sort(
        (a, b) => confidenceRank[b.confidence] - confidenceRank[a.confidence],
    );
    const best = ranked[0];
    if (!best) {
        return { candidates: ranked, confidence: 'absent' };
    }

    return {
        candidates: ranked,
        confidence: best.confidence === ranked[1]?.confidence ? 'doubtful' : best.confidence,
    };
};
