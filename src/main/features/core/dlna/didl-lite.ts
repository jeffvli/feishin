/** DIDL-Lite metadata for UPnP AVTransport (no Electron deps; unit-testable). */

export interface DidlTrackMetadata {
    albumArtUrl?: string;
    albumName?: string;
    artistName?: string;
    duration?: number;
    title: string;
}

export function buildDIDL(metadata: DidlTrackMetadata, url: string, mimeType: string): string {
    const title = escapeXml(metadata.title || 'Unknown Title');
    const artist = escapeXml(metadata.artistName || 'Unknown Artist');
    const album = escapeXml(metadata.albumName || 'Unknown Album');
    const art = escapeXml(metadata.albumArtUrl || '');
    const protocolInfo = `http-get:*:${mimeType}:*`;
    const durationAttr =
        metadata.duration !== undefined && metadata.duration > 0
            ? ` duration="${formatDuration(metadata.duration)}"`
            : '';
    return `
        <DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"
                   xmlns:dc="http://purl.org/dc/elements/1.1/"
                   xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">
            <item id="1" parentID="0" restricted="1">
                <dc:title>${title}</dc:title>
                <dc:creator>${artist}</dc:creator>
                <upnp:album>${album}</upnp:album>
                <upnp:class>object.item.audioItem.musicTrack</upnp:class>
                <upnp:albumArtURI>${art}</upnp:albumArtURI>
                <res protocolInfo="${protocolInfo}"${durationAttr}>${escapeXml(url)}</res>
            </item>
        </DIDL-Lite>
    `
        .replace(/\s+/g, ' ')
        .trim();
}

export function formatDuration(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function escapeXml(unsafe: string): string {
    if (!unsafe) return '';
    return unsafe.replace(/[<>&'"]/g, (c) => {
        switch (c) {
            case '"':
                return '&quot;';
            case '&':
                return '&amp;';
            case "'":
                return '&apos;';
            case '<':
                return '&lt;';
            case '>':
                return '&gt;';
            default:
                return c;
        }
    });
}
