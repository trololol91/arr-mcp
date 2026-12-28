import {readFile} from 'node:fs/promises';

import {describe, expect, it, vi} from 'vitest';

import {fakeFetch, status} from '../testing/fetch.js';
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
        await run(`${app}_list`, {type: 'calendar'});
        const query = new URLSearchParams(calls[0]?.path.split('?')[1]);
        const span = Date.parse(query.get('end') ?? '') - Date.parse(query.get('start') ?? '');
        expect(Math.round(span / 86400000)).toBe(days);
    });

    it.each(['sonarr', 'radarr'])('%s_list refuses an unknown type, and an option of another type', async (app) => {
        const calls = fakeFetch({});
        const types = ['queue', 'calendar', 'missing', 'health', 'disk_space', 'tags', 'release_profiles'];
        for (const type of ['x', 'constructor', undefined]) {
            await expect(run(`${app}_list`, {type})).rejects.toThrow(`Valid: ${types.join(', ')}`);
        }
        for (const [option, only] of [['days', 'calendar'], ['pageSize', 'missing']] as const) {
            for (const type of types.filter((t) => t !== only)) {
                await expect(run(`${app}_list`, {type, [option]: 5}))
                    .rejects.toThrow(`${option} works only with type "${only}", not "${type}"`);
            }
        }
        expect(calls).toEqual([]);
    });

    it('uses the given number of days', async () => {
        const calls = fakeFetch({'GET /api/v3/calendar': []});
        await run('sonarr_list', {type: 'calendar', days: 3});
        const query = new URLSearchParams(calls[0]?.path.split('?')[1]);
        const span = Date.parse(query.get('end') ?? '') - Date.parse(query.get('start') ?? '');
        expect(Math.round(span / 86400000)).toBe(3);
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

describe('qbt_list_torrents', () => {
    const list = 'GET /api/v2/torrents/info';
    const version = 'GET /api/v2/app/version';

    it.each([
        ['v4.6.7', 'paused', 'paused'],
        ['v4.6.7', 'stopped', 'paused'],
        ['v5.0.0', 'paused', 'stopped'],
        ['v5.0.0', 'stopped', 'stopped'],
        ['v10.0.0', 'paused', 'stopped']
    ])('asks %s for %s torrents with its own word', async (answer, filter, word) => {
        const calls = fakeFetch({[version]: status(200, answer), [list]: []});
        await expect(run('qbt_list_torrents', {filter})).resolves.toEqual([]);
        expect(calls.map((c) => c.path)).toEqual(['/api/v2/app/version', `/api/v2/torrents/info?filter=${word}`]);
    });

    it.each([['seeding', 'seeding'], ['errored', 'errored'], ['error', 'errored']])('asks for %s torrents as %s without asking for the version', async (filter, word) => {
        const calls = fakeFetch({[list]: []});
        await run('qbt_list_torrents', {filter});
        expect(calls.map((c) => c.path)).toEqual([`/api/v2/torrents/info?filter=${word}`]);
    });

    it.each(['<!DOCTYPE html><title>Sign in 5.0</title>', ''])('gives no list when the version is %j', async (answer) => {
        const calls = fakeFetch({[version]: status(200, answer), [list]: []});
        await expect(run('qbt_list_torrents', {filter: 'paused'})).rejects.toThrow(new Error(
            'qBittorrent\'s answer isn\'t a version as expected: check its address, '
            + 'and whether something in front of it answers instead, such as a login page'));
        expect(calls).toHaveLength(1);
    });
});

describe('qbt_delete_torrent', () => {
    const one = '0123456789abcdef0123456789abcdef01234567';
    const two = 'f'.repeat(40);

    it.each([
        ['the word for every torrent', 'all'],
        ['two hashes', `${one}|${two}`],
        ['an empty hash', ''],
        ['a missing hash', undefined],
        ['a list with one hash', [one]],
        ['a hash that is too short', one.slice(1)],
        ['a hash with something after it', `${one}\n`],
        ['a letter that is not hexadecimal', `g${one.slice(1)}`],
        ['the long hash of a version 2 torrent', 'a'.repeat(64)]
    ])('refuses %s before any request', async (_, hash) => {
        const calls = fakeFetch({'POST /api/v2/torrents/delete': null});
        for (const options of [{}, {deleteFiles: false}, {deleteFiles: true}]) {
            await expect(run('qbt_delete_torrent', {hash, ...options})).rejects.toThrow(
                'hash must be the "hash" of one torrent from qbt_list_torrents (40 hexadecimal characters), '
                + `got ${JSON.stringify(hash)}`);
        }
        expect(calls).toEqual([]);
    });

    it('takes a hash in capital letters', async () => {
        const calls = fakeFetch({'POST /api/v2/torrents/delete': null});
        const hash = one.toUpperCase();
        await run('qbt_delete_torrent', {hash});
        expect(calls.map((c) => c.body)).toEqual([`hashes=${hash}&deleteFiles=false`]);
    });
});
