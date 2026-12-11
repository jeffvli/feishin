/** Each entry describes one source occurrence, including repeated tracks. */
export type ImportDecision = { songId: string; status: 'include' } | { status: 'pending' | 'skip' };

export const buildImportPlan = (decisions: readonly ImportDecision[]) => {
    const pendingPositions: number[] = [];
    const skippedPositions: number[] = [];
    const songIds: string[] = [];

    decisions.forEach((decision, position) => {
        switch (decision.status) {
            case 'include':
                songIds.push(decision.songId);
                break;
            case 'pending':
                pendingPositions.push(position);
                break;
            case 'skip':
                skippedPositions.push(position);
                break;
        }
    });

    return { pendingPositions, skippedPositions, songIds };
};
