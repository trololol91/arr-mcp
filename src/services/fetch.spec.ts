import {describe, expect, it, vi} from 'vitest';

import {fetchFrom} from './fetch.js';

const messageFor = (url: string, init?: RequestInit): Promise<string> =>
    fetchFrom('Sonarr', url, init).then(() => '', (err: unknown) => (err as Error).message);

describe('fetchFrom', () => {
    it.each([
        ['ECONNREFUSED', 'Sonarr can\'t be reached (ECONNREFUSED)'],
        ['ENOTFOUND', 'Sonarr can\'t be reached (ENOTFOUND)'],
        ['ECONNRESET', 'Sonarr didn\'t answer (ECONNRESET), but may have carried out the request'],
        ['UND_ERR_SOCKET', 'Sonarr didn\'t answer (UND_ERR_SOCKET), but may have carried out the request']
    ])('says what %s means, without the address', async (code, message) => {
        const cause = Object.assign(new Error(`${code} sonarr.test:8989`), {code});
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', {cause})));
        await expect(messageFor('http://sonarr.test:8989')).resolves.toBe(message);
    });

    // The real fetch, which refuses these before it connects.
    it.each([
        ['an address without a scheme', 'sonarr.test', 'made-up-key'],
        ['an address with an unknown scheme', 'sonarr.test:8989', 'made-up-key'],
        ['a key that no header can hold', 'http://sonarr.test:8989', 'made-up\nkey']
    ])('points at the settings for %s', async (_, url, key) => {
        await expect(messageFor(url, {headers: {'X-Api-Key': key}})).resolves
            .toBe('Sonarr can\'t be reached: check its address and, if it has one, its key');
    });
});
