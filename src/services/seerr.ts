import {fetchFrom, parseJson} from './fetch.js';

const baseUrl = (): string => process.env.SEERR_URL ?? 'http://seerr:5055';
const apiKey = (): string => {
    const key = process.env.SEERR_API_KEY;
    if (!key) throw new Error('SEERR_API_KEY is not set');
    return key;
};

/** An answer from Seerr with an error status. */
export class SeerrError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.status = status;
    }
}

const serrFetch = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const url = `${baseUrl()}/api/v1${path}`;
    const res = await fetchFrom('Seerr', url, {
        method,
        headers: {
            'X-Api-Key': apiKey(),
            'Content-Type': 'application/json'
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
        const text = await res.text();
        throw new SeerrError(`Seerr ${method} ${path} → ${res.status}: ${text}`, res.status);
    }
    const text = await res.text();
    // Only a change may be answered with nothing.
    return text === '' && method !== 'GET' ? null : parseJson('Seerr', text);
};

export const serrGet = (path: string): Promise<unknown> => serrFetch('GET', path);
export const serrPost = (path: string, body: unknown): Promise<unknown> => serrFetch('POST', path, body);
