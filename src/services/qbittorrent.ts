import {fetchFrom, parseJson} from './fetch.js';

const baseUrl = (): string => process.env.QBT_URL ?? 'http://gluetun:9081';

const qbtFetch = async (method: string, path: string, body?: URLSearchParams): Promise<unknown> => {
    const url = `${baseUrl()}${path}`;
    const res = await fetchFrom('qBittorrent', url, {
        method,
        headers: body ? {'Content-Type': 'application/x-www-form-urlencoded'} : {},
        body: body?.toString()
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`qBittorrent ${method} ${path} → ${res.status}: ${text}`);
    }
    const text = await res.text();
    // A change is answered with a plain text or nothing, but never with a web page.
    if (method === 'GET' || text.trimStart().startsWith('<')) return parseJson('qBittorrent', text);
    try {
        return text ? JSON.parse(text) : null;
    } catch {
        return text || null;
    }
};

export const qbtGet = (path: string): Promise<unknown> => qbtFetch('GET', path);
export const qbtPost = (path: string, body: URLSearchParams): Promise<unknown> => qbtFetch('POST', path, body);
