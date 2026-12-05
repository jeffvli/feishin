// ssdp-discovery.ts
import dgram from 'dgram';
import http from 'http';
import os from 'os';

import { DlnaDevice } from './soap-client';

import log from '/@/main/logger';

const MEDIA_RENDERER_URN = 'urn:schemas-upnp-org:device:MediaRenderer:1';
const AV_TRANSPORT_TYPE = 'urn:schemas-upnp-org:service:AVTransport';
const RENDERING_CONTROL_TYPE = 'urn:schemas-upnp-org:service:RenderingControl';
const SSDP_ADDRESS = '239.255.255.250';
const SSDP_PORT = 1900;

export async function discoverDevices(timeout: number = 5000): Promise<DlnaDevice[]> {
    const locations = new Set<string>();
    const localAddresses = getLocalIpv4Addresses();
    const sockets = await Promise.all(
        localAddresses.map((addr) => createSocketForInterface(addr, locations)),
    );
    await new Promise<void>((r) => setTimeout(r, timeout - 500));

    for (const socket of sockets) {
        try {
            socket.close();
        } catch (error) {
            log.error('[DLNA] Failed to close SSDP discovery socket', error);
        }
    }
    const devices: DlnaDevice[] = [];
    for (const loc of locations) {
        try {
            const xml = await fetchXml(loc);
            const device = parseDevice(xml, loc);
            if (device) devices.push(device);
        } catch (error) {
            log.error(`[DLNA] Failed to load device description from ${loc}`, error);
        }
    }
    return devices;
}

function createSocketForInterface(
    localAddress: string,
    locations: Set<string>,
): Promise<dgram.Socket> {
    return new Promise((resolve) => {
        const socket = dgram.createSocket({ reuseAddr: true, type: 'udp4' });
        const message = Buffer.from(
            `M-SEARCH * HTTP/1.1\r\n` +
                `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
                `MAN: "ssdp:discover"\r\n` +
                `MX: 3\r\n` +
                `ST: ${MEDIA_RENDERER_URN}\r\n` +
                `\r\n`,
        );
        const send = () => {
            socket.send(message, 0, message.length, SSDP_PORT, SSDP_ADDRESS, () => {});
        };
        socket.once('error', (error) => {
            log.error(`[DLNA] SSDP discovery socket failed on ${localAddress}`, error);
            try {
                socket.close();
            } catch (closeError) {
                log.error('[DLNA] Failed to close errored SSDP discovery socket', closeError);
            }
            resolve(socket);
        });
        socket.on('message', (msg) => {
            const loc = msg.toString().match(/LOCATION:\s*(.+)\r?\n/i);
            if (loc) locations.add(loc[1].trim());
        });
        socket.bind(0, localAddress, () => {
            try {
                socket.setMulticastInterface(localAddress);
                socket.setMulticastTTL(4);
            } catch (error) {
                log.error(
                    `[DLNA] Failed to configure SSDP discovery socket on ${localAddress}`,
                    error,
                );
            }
            send();
            setTimeout(send, 500);
            setTimeout(send, 1500);
            resolve(socket);
        });
    });
}

function decodeXml(str: string | undefined): string | undefined {
    if (!str) return str;
    return str
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function fetchXml(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => resolve(data));
        });
        req.on('error', reject);
        req.setTimeout(3000, () => req.destroy(new Error('timeout')));
    });
}

function getLocalIpv4Addresses(): string[] {
    const addresses: string[] = [];
    for (const ifaces of Object.values(os.networkInterfaces())) {
        for (const iface of ifaces ?? []) {
            if (iface.family === 'IPv4' && !iface.internal) {
                addresses.push(iface.address);
            }
        }
    }
    return addresses.length > 0 ? addresses : ['0.0.0.0'];
}

function getServiceVersion(svcType: string, serviceType: string): number | null {
    if (!svcType.startsWith(`${serviceType}:`)) return null;

    const version = Number(svcType.slice(serviceType.length + 1));
    return Number.isInteger(version) && version >= 1 ? version : null;
}

function parseDevice(xml: string, location: string): DlnaDevice | null {
    // Simple XML parsing without external dependencies
    const udn = xml.match(/<UDN>([^<]+)<\/UDN>/);
    const baseUrl = new URL(location);
    const base = `${baseUrl.protocol}//${baseUrl.host}`;

    // For Sonos speakers only. I haven't been able to test with other devices, which might need similar name sanitisation.
    const roomName = decodeXml(xml.match(/<roomName>([^<]+)<\/roomName>/)?.[1]?.trim());
    const modelName = decodeXml(xml.match(/<modelName>([^<]+)<\/modelName>/)?.[1]?.trim());
    const friendlyName = decodeXml(xml.match(/<friendlyName>([^<]+)<\/friendlyName>/)?.[1]?.trim());
    let name: string;
    if (roomName && modelName) {
        name = `${roomName} (${modelName})`;
    } else if (roomName) {
        name = roomName;
    } else if (friendlyName && !friendlyName.startsWith('RINCON_')) {
        name = friendlyName;
    } else if (modelName) {
        name = modelName;
    } else {
        name = 'Unknown DLNA Device';
    }

    let controlUrl = '';
    let eventSubUrl = '';
    let avTransportServiceType = '';
    let avTransportVersion = 0;
    let renderingControlUrl = '';
    let renderingControlServiceType = '';
    let renderingControlVersion = 0;

    // Find all service blocks
    const serviceRegex = /<service>(.*?)<\/service>/gs;
    let match: null | RegExpExecArray;
    while ((match = serviceRegex.exec(xml)) !== null) {
        const block = match[1];
        const typeMatch = block.match(/<serviceType>([^<]+)<\/serviceType>/);
        const urlMatch = block.match(/<controlURL>([^<]+)<\/controlURL>/);
        const eventMatch = block.match(/<eventSubURL>([^<]+)<\/eventSubURL>/);

        if (typeMatch && urlMatch) {
            const svcType = typeMatch[1].trim();
            const svcUrl = urlMatch[1].trim();
            const fullUrl = new URL(svcUrl, `${base}/`).toString();

            const avTransportServiceVersion = getServiceVersion(svcType, AV_TRANSPORT_TYPE);
            if (
                avTransportServiceVersion !== null &&
                avTransportServiceVersion > avTransportVersion
            ) {
                avTransportVersion = avTransportServiceVersion;
                avTransportServiceType = svcType;
                controlUrl = fullUrl;
                eventSubUrl = eventMatch
                    ? new URL(eventMatch[1].trim(), `${base}/`).toString()
                    : '';
            }

            const renderingControlServiceVersion = getServiceVersion(
                svcType,
                RENDERING_CONTROL_TYPE,
            );
            if (
                renderingControlServiceVersion !== null &&
                renderingControlServiceVersion > renderingControlVersion
            ) {
                renderingControlVersion = renderingControlServiceVersion;
                renderingControlServiceType = svcType;
                renderingControlUrl = fullUrl;
            }
        }
    }

    if (!controlUrl) {
        log.warn(`[DLNA] Ignoring ${location}: no AVTransport service in device description`);
        return null;
    }

    return {
        controlUrl,
        eventSubUrl: eventSubUrl || undefined,
        avTransportServiceType,
        id: udn?.[1] ?? location,
        location,
        name,
        renderingControlServiceType: renderingControlServiceType || undefined,
        renderingControlUrl: renderingControlUrl || controlUrl,
    };
}
