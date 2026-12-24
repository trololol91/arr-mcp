import type * as nodeFs from 'node:fs';
import {
    chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync,
    writeFileSync
} from 'node:fs';
import {createServer, request} from 'node:http';
import type {Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {openConnectionStore} from './connection-store.js';
import type {ConnectionStore, Registration, Tokens} from './connection-store.js';
import {runCommand, startControl} from './control.js';

const disk = vi.hoisted(() => ({full: false}));
vi.mock('node:fs', async (original) => {
    const fs = await original<typeof nodeFs>();
    return {
        ...fs,
        renameSync: (from: string, to: string) => {
            if (disk.full) throw new Error('made-up disk error');
            fs.renameSync(from, to);
        }
    };
});

let dir: string;
let data: string;
let folder: string;
let store: ConnectionStore<Registration>;
let control: Server | undefined;

const open = (): ConnectionStore<Registration> =>
    openConnectionStore<Registration>({dir: data, key: 'made-up-token', log: () => undefined});
const connect = (id: string, name = `App ${id}`, address = 'https://client.test/callback'): Tokens =>
    store.connect({client_id: id, client_name: name}, address);
const run = async (...args: string[]): Promise<{code: number; out: string; err: string}> => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCommand(args, (t) => out.push(t), (t) => err.push(t));
    return {code, out: out.join('\n'), err: err.join('\n')};
};
const stop = async (): Promise<void> => {
    const running = control;
    control = undefined;
    if (running) await new Promise((resolve) => running.close(resolve));
};

beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'arr-mcp-'));
    vi.stubEnv('TMPDIR', dir);
    vi.stubEnv('MCP_PORT', '3999');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    data = join(dir, 'data');
    folder = join(dir, 'arr-mcp-3999');
    store = open();
    control = await startControl(store);
});
afterEach(async () => {
    disk.full = false;
    vi.restoreAllMocks();
    await stop();
    store.close();
    rmSync(dir, {recursive: true});
});

describe('the command', () => {
    it('lists the connected apps', async () => {
        expect(await run('list')).toEqual({code: 0, out: 'No app is connected.', err: ''});
        connect('one');
        connect('two');
        const {code, out} = await run('list');
        const lines = out.split('\n');
        expect([code, lines.length]).toEqual([0, 3]);
        expect(lines[1]).toMatch(/^[0-9a-f]{8}( {2}\d{4}-\d\d-\d\d \d\d:\d\d UTC){2} {2}https/);
        expect(lines[1]).toContain('  https://client.test/callback  ');
        expect(lines[1]).toMatch(/ "App one"$/);
    });

    it('disconnects one app, from the next request on', async () => {
        const one = connect('one');
        const two = connect('two');
        const id = store.list()[0]?.id ?? '';
        expect(await run('disconnect', id)).toEqual({code: 0, out: 'Disconnected: 1 app.', err: ''});
        expect(store.verify(one.access)).toBeUndefined();
        expect(store.refresh('one', one.refresh)).toBeUndefined();
        expect(store.verify(two.access)).toBeDefined();
        const again = await run('disconnect', id);
        expect([again.code, again.out]).toEqual([1, '']);
        expect(again.err).toContain('No connected app has this ID');
    });

    it('disconnects all apps', async () => {
        const all = [connect('one'), connect('two')];
        expect(await run('disconnect', '--all')).toEqual({code: 0, out: 'Disconnected: 2 apps.', err: ''});
        for (const {access} of all) expect(store.verify(access)).toBeUndefined();
        expect((await run('disconnect', '--all')).out).toBe('No app is connected.');
        store.close();
        store = open();
        expect(store.list()).toEqual([]);
    });

    it('explains how to use it when it is typed wrong, and does nothing', async () => {
        const {access} = connect('one');
        for (const args of [[], ['x'], ['list', 'x'], ['disconnect'], ['disconnect', '--al'], ['disconnect', ''], ['disconnect', '--all', 'x']]) {
            const {code, err} = await run(...args);
            expect([code, err]).toEqual([2, expect.stringContaining('disconnect <id>')]);
        }
        expect((await run('disconnect', '../x?y')).code).toBe(1);
        expect(store.verify(access)).toBeDefined();
    });

    it('shows what an app chose without control characters or a false column', async () => {
        connect('one', 'Good\u001b[2J\nid\u202e\u2028\u0007');
        connect('two', 'Fake  https://good.test/callback', 'https://evil.test/callback');
        connect('three', 'x'.repeat(1000));
        connect('four', '\u200b');
        connect('five', 'a" \t "b');
        const names = (await run('list')).out.split('\n').slice(1).map((line) => line.split(/ {2,}/));
        expect(names.map((columns) => columns.length)).toEqual([5, 5, 5, 5, 5]);
        expect(names.map((columns) => columns[4])).toEqual([
            '"Good[2Jid"', '"Fake https://good.test/callback"', `"${'x'.repeat(59)}…"`, '""', '"a\\" \\"b"'
        ]);
        expect(names[1]?.[3]).toBe('https://evil.test/callback');
    });

    it('shows the return address as it is, but never a false host', async () => {
        const long = `${'good.test.'.repeat(20)}evil.test`;
        const shown = {
            'https://good.test:pw@evil.test/a?b=c#d': 'https://evil.test/a',
            'app.test:/callback': 'app.test:/callback',
            'foo:good.test/x': 'foo:good.test/x',
            'foo:/.//good.test/x': 'foo:/.//good.test/x',
            [`https://${long}/x`]: `https://…${long.slice(-79)}/x`,
            [`https://evil.test/${'x'.repeat(500)}`]: `https://evil.test/${'x'.repeat(101)}…`
        };
        Object.keys(shown).forEach((address, i) => connect(`app${i}`, 'x', address));
        const lines = (await run('list')).out.split('\n').slice(1);
        expect(lines.map((line) => line.split(/ {2,}/)[3])).toEqual(Object.values(shown));
    });

    it('says when a disconnect is not saved yet, also when asked again', async () => {
        const {access} = connect('one');
        const id = store.list()[0]?.id ?? '';
        disk.full = true;
        for (const args of [['disconnect', id], ['disconnect', id], ['disconnect', '--all']]) {
            const {code, err} = await run(...args);
            expect([code, err]).toEqual([1, expect.stringContaining('isn\'t saved yet')]);
        }
        expect(store.verify(access)).toBeUndefined();
        disk.full = false;
        connect('two');   // any later save includes it
        expect((await run('disconnect', '--all')).code).toBe(0);
    });

    it('fails on a server that no longer owns the file, and changes nothing', async () => {
        connect('one');
        const id = store.list()[0]?.id ?? '';
        const newer = open();
        const before = readFileSync(join(data, 'connections.json'), 'utf-8');
        for (const args of [['list'], ['disconnect', id], ['disconnect', '--all']]) {
            const {code, out, err} = await run(...args);
            expect([code, out, err]).toEqual([1, '', expect.stringContaining('another server')]);
        }
        expect(readFileSync(join(data, 'connections.json'), 'utf-8')).toBe(before);
        newer.close();
    });

    it('fails when the file is missing', async () => {
        const file = join(data, 'connections.json');
        renameSync(file, `${file}.away`);
        expect((await run('list')).code).toBe(1);
    });

    it('fails when no server runs, or something else answers', async () => {
        await stop();
        expect(await run('list')).toMatchObject({code: 1, err: expect.stringContaining('No server found') as string});
        control = createServer((_req, res) => { res.end('x'); });
        await new Promise<void>((resolve) => control?.listen(join(folder, 'control.sock'), resolve));
        expect((await run('list')).code).toBe(1);
    });
});

describe('the socket', () => {
    it('is in a folder of its own that only this user can open, not in DATA_DIR', () => {
        expect(statSync(folder).mode & 0o777).toBe(0o700);
        expect(statSync(join(folder, 'control.sock')).isSocket()).toBe(true);
        expect(folder.startsWith(data)).toBe(false);
    });

    it('replaces one that was left over', async () => {
        await stop();
        writeFileSync(join(folder, 'control.sock'), '');
        control = await startControl(store);
        expect((await run('list')).code).toBe(0);
    });

    it('is not made, and not used, in a folder that others can open', async () => {
        await stop();
        chmodSync(folder, 0o755);
        await expect(startControl(store)).rejects.toThrow('only this user');
        expect((await run('list')).err).toContain('only this user');
        rmSync(folder, {recursive: true});
        mkdirSync(join(dir, 'elsewhere'), {mode: 0o700});
        symlinkSync(join(dir, 'elsewhere'), folder);
        await expect(startControl(store)).rejects.toThrow('only this user');
        expect((await run('list')).err).toContain('only this user');
    });

    it('refuses anything that is not a command', async () => {
        const {access} = connect('one');
        const send = (method: string, path: string): Promise<number | undefined> =>
            new Promise((resolve, reject) => {
                request({socketPath: join(folder, 'control.sock'), method, path}, (res) => {
                    res.resume();
                    resolve(res.statusCode);
                }).on('error', reject).end();
            });
        for (const [method, path] of [['POST', '/'], ['GET', '/x'], ['PUT', '/x']] as const) {
            expect(await send(method, path)).toBe(400);
        }
        expect(store.verify(access)).toBeDefined();
    });

    it('says nothing about internals when a command fails', async () => {
        const broken = {
            list: () => { throw new Error('internal detail'); },
            disconnect: () => ({found: false, saved: true}),
            disconnectAll: () => ({count: 0, saved: true})
        };
        await stop();
        control = await startControl(broken);
        const {code, err} = await run('list');
        expect(code).toBe(1);
        expect(err).not.toContain('internal detail');
        expect(vi.mocked(console.error)).toHaveBeenCalled();
    });
});
