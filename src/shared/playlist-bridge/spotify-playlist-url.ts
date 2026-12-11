const playlistPath = /^\/playlist\/([A-Za-z0-9]{22})\/?$/;

/** Extract the ID for the official API. The supplied URL is never fetched. */
export const parseSpotifyPlaylistId = (input: string): null | string => {
    let url: URL;
    try {
        url = new URL(input.trim());
    } catch {
        return null;
    }

    if (url.origin !== 'https://open.spotify.com' || url.username || url.password) {
        return null;
    }

    return playlistPath.exec(url.pathname)?.[1] ?? null;
};
