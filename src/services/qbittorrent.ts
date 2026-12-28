import {fetchFrom, parseJson} from './fetch.js';

const baseUrl = (): string => process.env.QBT_URL ?? 'http://gluetun:9081';

const qbtText = async (method: string, path: string, body?: URLSearchParams): Promise<string> => {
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
    return res.text();
};

const qbtFetch = async (method: string, path: string, body?: URLSearchParams): Promise<unknown> => {
    const text = await qbtText(method, path, body);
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

/** The first number of the version that answers, such as 5. The answer is a text like "v5.1.0". */
export const qbtMajorVersion = async (): Promise<number> => {
    const major = /^v?(\d+)\./.exec(await qbtText('GET', '/api/v2/app/version'))?.[1];
    if (major !== undefined) return Number(major);
    throw new Error('qBittorrent\'s answer isn\'t a version as expected: check its address, '
        + 'and whether something in front of it answers instead, such as a login page');
};
