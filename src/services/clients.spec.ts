import {describe, expect, it, vi} from 'vitest';

import {fakeFetch, status} from '../testing/fetch.js';
import {anilistQuery} from './anilist.js';
import {qbtGet, qbtPost} from './qbittorrent.js';
import {radarrDelete, radarrGet, radarrPut} from './radarr.js';
import {serrGet, serrPost} from './seerr.js';
import {sonarrDelete, sonarrGet, sonarrPost} from './sonarr.js';
import {tmdbGet} from './tmdb.js';

describe('API clients', () => {
    it.each([
        ['Sonarr', sonarrGet, 'http://sonarr.test', '/api/v3', 'sonarr-key', 'SONARR_API_KEY'],
        ['Radarr', radarrGet, 'http://radarr.test', '/api/v3', 'radarr-key', 'RADARR_API_KEY'],
        ['Seerr', serrGet, 'http://seerr.test', '/api/v1', 'seerr-key', 'SEERR_API_KEY']
    ])('%s sends its key and reports errors', async (name, get, _url, prefix, key, variable) => {
        const calls = fakeFetch({
            [`GET ${prefix}/ok`]: {fine: true},
            [`GET ${prefix}/bad`]: status(500, 'broken')
        });
        await expect(get('/ok')).resolves.toEqual({fine: true});
        expect(calls[0]?.headers['X-Api-Key']).toBe(key);
        await expect(get('/bad')).rejects.toThrow(`${name} GET /bad → 500: broken`);
        vi.stubEnv(variable, '');
        await expect(get('/ok')).rejects.toThrow(`${variable} is not set`);
    });

    it('sends bodies as JSON and accepts an empty answer', async () => {
        const calls = fakeFetch({
            'POST /api/v3/command': null,
            'DELETE /api/v3/x': null,
            'PUT /api/v3/movie/1': {id: 1},
            'POST /api/v1/request': {id: 2}
        });
        await expect(sonarrPost('/command', {name: 'a'})).resolves.toBeNull();
        await expect(sonarrDelete('/x')).resolves.toBeNull();
        await expect(radarrDelete('/x', {ids: [1]})).resolves.toBeNull();
        await expect(radarrPut('/movie/1', {id: 1})).resolves.toEqual({id: 1});
        await expect(serrPost('/request', {})).resolves.toEqual({id: 2});
        expect(calls.map((c) => c.body)).toEqual([{name: 'a'}, undefined, {ids: [1]}, {id: 1}, {}]);
    });

    it('qBittorrent answers can be JSON, text or empty', async () => {
        const calls = fakeFetch({
            'GET /json': [1],
            'GET /text': status(200, 'Ok.'),
            'GET /empty': null,
            'POST /form': status(403, 'Forbidden')
        });
        await expect(qbtGet('/json')).resolves.toEqual([1]);
        await expect(qbtGet('/text')).resolves.toBe('Ok.');
        await expect(qbtGet('/empty')).resolves.toBeNull();
        await expect(qbtPost('/form', new URLSearchParams({a: 'b c'})))
            .rejects.toThrow('qBittorrent POST /form → 403: Forbidden');
        expect(calls[3]?.body).toBe('a=b+c');
    });

    it.each([
        ['Sonarr', () => sonarrGet('/x')],
        ['Radarr', () => radarrGet('/x')],
        ['Seerr', () => serrGet('/x')],
        ['qBittorrent', () => qbtGet('/x')],
        ['TMDB', () => tmdbGet('/x')],
        ['AniList', () => anilistQuery('{x}')]
    ])('names %s when it can\'t be reached, without its address or key', async (name, get) => {
        // fetch can quote both: an address that it can't parse, a key that no header can hold.
        vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
            Promise.reject(new TypeError(`failed: ${url} ${JSON.stringify(init?.headers)}`)));
        const message = await get().then(() => '', (err: unknown) => (err as Error).message);
        expect(message).toBe(`${name} can't be reached: check its address and, if it has one, its key`);
    });
});
