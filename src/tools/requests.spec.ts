import {describe, expect, it} from 'vitest';

import {fakeFetch} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {qbtTools} from './qbittorrent.js';
import {radarrTools} from './radarr.js';
import {serrTools} from './seerr.js';
import {sonarrTools} from './sonarr.js';

const run = runner([...sonarrTools, ...radarrTools, ...serrTools, ...qbtTools]);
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

    it('explains when the VPN port file is missing', async () => {
        await expect(run('qbt_sync_vpn_port')).rejects.toThrow('Could not read gluetun forwarded port');
    });
});
