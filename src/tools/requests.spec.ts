import {readFile} from 'node:fs/promises';

import {describe, expect, it, vi} from 'vitest';

import {fakeFetch} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {qbtTools} from './qbittorrent.js';
import {radarrTools} from './radarr.js';
import {sonarrTools} from './sonarr.js';

vi.mock('node:fs/promises', () => ({readFile: vi.fn()}));

const run = runner([...sonarrTools, ...radarrTools, ...qbtTools]);

describe('requests', () => {
    it('refuses a call without its id instead of asking for "undefined"', async () => {
        const calls = fakeFetch({});
        await expect(run('radarr_get_movie')).rejects.toThrow('got undefined');
        expect(calls).toEqual([]);
    });

    it.each([['sonarr', 7], ['radarr', 30]])('%s calendar covers %i days', async (app, days) => {
        const calls = fakeFetch({'GET /api/v3/calendar': []});
        await run(`${app}_get_calendar`);
        const query = new URLSearchParams(calls[0]?.path.split('?')[1]);
        const span = Date.parse(query.get('end') ?? '') - Date.parse(query.get('start') ?? '');
        expect(Math.round(span / 86400000)).toBe(days);
    });

    it('leaves rejected releases out of the interactive searches', async () => {
        fakeFetch({'GET /api/v3/release': [{guid: 'a'}, {guid: 'b', rejected: true}]});
        await expect(run('sonarr_interactive_search', {episodeId: 1})).resolves.toEqual([{guid: 'a'}]);
        await expect(run('radarr_interactive_search', {movieId: 1})).resolves.toEqual([{guid: 'a'}]);
    });

    it('changes nothing when the VPN port file is missing or has no port', async () => {
        const calls = fakeFetch({});
        vi.mocked(readFile).mockRejectedValueOnce(new Error('no such file'));
        await expect(run('qbt_sync_vpn_port')).rejects.toThrow('Could not read gluetun forwarded port: Error: no such file');
        vi.mocked(readFile).mockResolvedValueOnce('none');
        await expect(run('qbt_sync_vpn_port')).rejects.toThrow('Invalid port');
        expect(calls).toEqual([]);
    });
});
