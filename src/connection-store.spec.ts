import {mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import type * as nodeFs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {openConnectionStore, StoreUnavailableError} from './connection-store.js';
import type {ConnectionStore, Registration, Tokens} from './connection-store.js';

const disk = vi.hoisted(() => ({broken: undefined as 'file' | 'folder' | 'permission' | undefined}));

// Not with permissions: those don't stop root. Nothing is really flushed: a test can save hundreds
// of times, and on a busy disk that takes longer than Vitest waits.
vi.mock('node:fs', async (original) => {
    const fs = await original<typeof nodeFs>();
    const fsyncSync = (fd: number): void => {
        const kind = fs.fstatSync(fd).isDirectory() ? 'folder' : 'file';
        if (disk.broken === kind) throw new Error('made-up disk error');
    };
    const readFileSync = (path: string, encoding: 'utf-8'): string => {
        if (disk.broken === 'permission') throw Object.assign(new Error('no access'), {code: 'EACCES'});
        return fs.readFileSync(path, encoding);
    };
    return {...fs, fsyncSync, readFileSync};
});

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const KEY = 'made-up-token';
const callback = 'https://client.test/callback';
const app = (id: string): Registration & {scope: string} =>
    ({client_id: id, client_name: `App ${id}`, scope: 'kept'});

let dir: string;
let file: string;
let log: ReturnType<typeof vi.fn<(message: string) => void>>;
let open: ConnectionStore<Registration>[];
let store: ConnectionStore<Registration>;

const start = (key = KEY): ConnectionStore<Registration> => {
    const opened = openConnectionStore<Registration>({dir, key, log});
    open.push(opened);
    return opened;
};
/** What a restart does: the memory is gone, the file stays. */
const restart = (key = KEY): void => {
    store.close();
    store = start(key);
};
/** Longer than some minutes: moves only the clock, not through every check in between. */
const wait = (ms: number): void => {
    if (ms < HOUR / 2) vi.advanceTimersByTime(ms);
    else vi.setSystemTime(Date.now() + ms);
};
const must = (tokens: Tokens | undefined): Tokens => {
    if (!tokens) throw new Error('no tokens');
    return tokens;
};
const logged = (): string => log.mock.calls.join('\n');
const breakDisk = (): void => { disk.broken = 'file'; };
const repairDisk = (): void => { disk.broken = undefined; };

beforeEach(() => {
    vi.useFakeTimers({toFake: ['Date', 'setInterval', 'clearInterval']});
    dir = mkdtempSync(join(tmpdir(), 'arr-mcp-'));
    file = join(dir, 'connections.json');
    log = vi.fn<(message: string) => void>();
    open = [];
    store = start();
});
afterEach(() => {
    for (const s of open) s.close();
    vi.useRealTimers();
    repairDisk();
    rmSync(dir, {recursive: true});
});

describe('tokens', () => {
    it('gives each app its own, and knows whose they are', () => {
        const one = store.connect(app('one'), callback);
        const two = store.connect(app('two'), callback);
        expect(new Set([one.access, one.refresh, two.access, two.refresh]).size).toBe(4);
        expect(store.verify(one.access)?.clientId).toBe('one');
        expect(store.verify(two.access)?.clientId).toBe('two');
        for (const wrong of ['', 'x', KEY, one.refresh]) expect(store.verify(wrong)).toBeUndefined();
    });

    it('end after 24 hours and after 90 days', () => {
        const {access, refresh, accessExpiresAt} = store.connect(app('one'), callback);
        expect(accessExpiresAt).toBe(Date.now() + DAY);
        wait(DAY - SECOND);
        expect(store.verify(access)?.expiresAt).toBe(accessExpiresAt);
        wait(SECOND);
        expect(store.verify(access)).toBeUndefined();
        wait(88 * DAY);
        const next = must(store.refresh('one', refresh));
        wait(90 * DAY);
        expect(store.refresh('one', next.refresh)).toBeUndefined();
        expect(store.list()).toEqual([]);
    });

    it('survive a restart, but not another MCP_AUTH_TOKEN', () => {
        const {access, refresh} = store.connect(app('one'), callback);
        restart();
        expect(store.verify(access)?.clientId).toBe('one');
        restart('another-made-up-token');
        expect(store.verify(access)).toBeUndefined();
        expect(store.refresh('one', refresh)).toBeUndefined();
    });

    it('are not in the file, and neither is MCP_AUTH_TOKEN', () => {
        const first = store.connect(app('one'), callback);
        const second = must(store.refresh('one', first.refresh));
        const text = readFileSync(file, 'utf-8');
        for (const secret of [KEY, first.access, first.refresh, second.access, second.refresh]) {
            expect(text).not.toContain(secret);
        }
        expect(statSync(file).mode & 0o777).toBe(0o600);
        expect(readdirSync(dir)).toEqual(['connections.json']);
    });
});

describe('refresh', () => {
    it('gives a new pair; the previous access token works until it expires', () => {
        const first = store.connect(app('one'), callback);
        wait(HOUR);
        const second = must(store.refresh('one', first.refresh));
        expect(second.access).not.toBe(first.access);
        expect(second.refresh).not.toBe(first.refresh);
        expect(store.verify(second.access)).toBeDefined();
        wait(2 * HOUR);
        expect(store.verify(first.access)).toBeDefined();
    });

    it('is only for the app that the token was given to', () => {
        const {access, refresh} = store.connect(app('one'), callback);
        store.connect(app('two'), callback);
        expect(store.refresh('two', refresh)).toBeUndefined();
        expect(store.refresh('one', access)).toBeUndefined();
        expect(store.refresh('one', refresh)).toBeDefined();
    });

    it('repeats the same pair until 60 seconds after its first use', () => {
        const first = store.connect(app('one'), callback);
        const second = must(store.refresh('one', first.refresh));
        wait(2 * HOUR);   // the answer was lost
        expect(store.refresh('one', first.refresh)).toEqual(second);
        store.verify(second.access);
        wait(60 * SECOND);
        expect(store.refresh('one', first.refresh)).toEqual(second);
        expect(store.list()).toHaveLength(1);
    });

    it('replaces a pair that nobody used when its access token has expired', () => {
        const first = store.connect(app('one'), callback);
        const lost = must(store.refresh('one', first.refresh));
        wait(2 * DAY);
        const second = must(store.refresh('one', first.refresh));
        expect(store.verify(second.access)).toBeDefined();
        expect(store.refresh('one', lost.refresh)).toBeUndefined();
        expect(store.list()).toHaveLength(1);
    });

    it('disconnects the app when an old token comes back later', () => {
        const first = store.connect(app('one'), callback);
        const other = store.connect(app('two'), callback);
        const second = must(store.refresh('one', first.refresh));
        store.verify(second.access);
        wait(61 * SECOND);
        expect(store.refresh('one', first.refresh)).toBeUndefined();
        expect(store.verify(second.access)).toBeUndefined();
        expect(store.refresh('one', second.refresh)).toBeUndefined();
        expect(store.verify(other.access)).toBeDefined();
        expect(logged()).toContain('may be stolen');
    });

    it('notices an old token for as long as it would have been valid', () => {
        const first = store.connect(app('one'), callback);
        let last = first;
        for (let day = 0; day < 89; day++) {
            last = must(store.refresh('one', last.refresh));
            wait(DAY);
        }
        restart();
        expect(store.refresh('one', first.refresh)).toBeUndefined();
        expect(store.refresh('one', last.refresh)).toBeUndefined();
        expect(store.list()).toEqual([]);
    });

    it('disconnects an app that would get more than 1000 pairs', () => {
        const first = store.connect(app('one'), callback);
        const other = store.connect(app('two'), callback);
        const second = must(store.refresh('one', first.refresh));
        const saved = JSON.parse(readFileSync(file, 'utf-8')) as {connections: {pairs: object[]}[]};
        const pairs = saved.connections[0]?.pairs ?? [];
        const [oldest, newest] = pairs;
        const filler = Array.from({length: 997}, (_, i) => ({...oldest, access: `a${i}`, refresh: `r${i}`}));
        pairs.splice(0, 2, {...oldest}, ...filler, {...newest});
        writeFileSync(file, JSON.stringify(saved));
        restart();
        const last = must(store.refresh('one', second.refresh));   // number 1000
        expect(store.verify(last.access)).toBeDefined();
        expect(store.refresh('one', last.refresh)).toBeUndefined();
        expect(store.verify(last.access)).toBeUndefined();
        expect(store.verify(other.access)).toBeDefined();
        expect(store.client('one')).toEqual(app('one'));   // can sign in again
        expect(logged()).toContain('refreshed too often');
    });

    it('counts a refresh as the first use of a pair', () => {
        const first = store.connect(app('one'), callback);
        const second = must(store.refresh('one', first.refresh));
        const third = must(store.refresh('one', second.refresh));
        expect(store.refresh('one', first.refresh)).toEqual(second);
        wait(61 * SECOND);
        expect(store.refresh('one', first.refresh)).toBeUndefined();
        expect(store.verify(third.access)).toBeUndefined();
    });

    it('after a restart: replaces an unused pair, and leaves a used one alone', () => {
        const first = store.connect(app('one'), callback);
        const lost = must(store.refresh('one', first.refresh));
        restart();
        const second = must(store.refresh('one', first.refresh));
        expect(second).not.toEqual(lost);
        expect(store.verify(lost.access)).toBeUndefined();
        store.verify(second.access);
        restart();
        expect(store.refresh('one', first.refresh)).toBeUndefined();
        expect(store.verify(second.access)).toBeDefined();
    });

    it('knows of the first use right after a restart', () => {
        const first = store.connect(app('one'), callback);
        const second = must(store.refresh('one', first.refresh));
        store.verify(second.access);
        restart();
        wait(61 * SECOND);
        expect(store.refresh('one', first.refresh)).toBeUndefined();
        expect(store.verify(second.access)).toBeUndefined();
    });
});

describe('connections', () => {
    it('can be listed and ended one by one', () => {
        const one = store.connect(app('one'), callback);
        const two = store.connect(app('two'), callback);
        const [first] = store.list();
        expect(first).toEqual({
            id: first?.id, name: 'App one', redirectUri: callback, signedInAt: Date.now(), lastUsedAt: Date.now()
        });
        expect(store.disconnect(first?.id ?? '')).toEqual({found: true, saved: true});
        expect(store.disconnect(first?.id ?? '')).toEqual({found: false, saved: true});
        restart();
        expect(store.verify(one.access)).toBeUndefined();
        expect(store.refresh('one', one.refresh)).toBeUndefined();
        expect(store.verify(two.access)).toBeDefined();
    });

    it('are replaced when the same app signs in again, also after a disconnect', () => {
        const before = store.connect(app('one'), callback);
        const after = store.connect(app('one'), callback);
        expect(store.verify(before.access)).toBeUndefined();
        expect(store.verify(after.access)).toBeDefined();
        store.disconnect(store.list()[0]?.id ?? '');
        expect(store.client('one')).toEqual(app('one'));
        expect(store.verify(store.connect(app('one'), callback).access)).toBeDefined();
        expect(store.list()).toHaveLength(1);
    });

    it('end when the app revokes one of its own tokens', () => {
        for (const kind of ['access', 'refresh'] as const) {
            const mine = store.connect(app('one'), callback);
            const other = store.connect(app('two'), callback);
            expect(store.revoke('one', other[kind])).toBe(true);
            expect(store.revoke('one', 'x')).toBe(true);
            expect(store.verify(other.access)).toBeDefined();
            expect(store.revoke('one', mine[kind])).toBe(true);
            expect(store.verify(mine.access)).toBeUndefined();
        }
    });

    it('save when they were last used, at most once an hour', () => {
        const {access} = store.connect(app('one'), callback);
        store.verify(access);
        const text = readFileSync(file, 'utf-8');
        wait(HOUR - SECOND);
        store.verify(access);
        expect(readFileSync(file, 'utf-8')).toBe(text);
        wait(SECOND);
        store.verify(access);
        restart();
        expect(store.list()[0]?.lastUsedAt).toBe(Date.now());
    });

    it('leave their registration behind for 90 days, and for 100 apps', () => {
        for (let i = 0; i <= 101; i++) {
            store.connect(app(`app${i}`), callback);
            if (i > 0) store.disconnect(store.list().at(-1)?.id ?? '');
            wait(SECOND);
        }
        expect(store.client('app0')).toBeDefined();   // still connected
        expect(store.client('app1')).toBeUndefined();
        expect(store.client('app2')).toBeDefined();
        wait(90 * DAY);
        restart();
        expect(store.client('app101')).toBeUndefined();
        expect(store.client('unknown')).toBeUndefined();
    });
});

describe('the file', () => {
    it('stops the start when it is damaged', () => {
        for (const text of ['{', '{}', '']) {
            writeFileSync(file, text);
            expect(() => start()).toThrow('damaged');
            expect(readFileSync(file, 'utf-8')).toBe(text);
        }
    });

    it('stops the start when its folder can\'t be written', () => {
        breakDisk();
        expect(() => start()).toThrow('Can\'t write to');
    });

    it('doesn\'t call the file damaged when it may not be opened', () => {
        disk.broken = 'permission';
        expect(() => start()).toThrow('Can\'t write to');
    });

    it('stops the start with the same message when its folder can\'t be made', () => {
        const inFile = join(file, 'data');
        expect(() => openConnectionStore({dir: inFile, key: KEY, log})).toThrow(`Can't write to ${inFile}`);
    });

    it('counts as saved when only the folder can\'t be flushed, and says so once', () => {
        disk.broken = 'folder';
        const {access} = store.connect(app('one'), callback);
        store.verify(access);
        expect(log).toHaveBeenCalledTimes(1);
        expect(logged()).toContain('power cut');
        restart();
        expect(store.verify(access)).toBeDefined();
    });

    it('is made in a new folder, and half-written copies are removed', () => {
        writeFileSync(join(dir, 'connections.json.x.tmp'), 'half');
        restart();
        expect(readdirSync(dir)).toEqual(['connections.json']);
        const nested = openConnectionStore({dir: join(dir, 'a', 'b'), key: KEY, log});
        nested.close();
        expect(readdirSync(join(dir, 'a', 'b'))).toEqual(['connections.json']);
    });

    it('gives out nothing and changes nothing when it can\'t be saved', () => {
        const first = store.connect(app('one'), callback);
        const text = readFileSync(file, 'utf-8');
        breakDisk();
        expect(() => store.connect(app('two'), callback)).toThrow(StoreUnavailableError);
        expect(() => store.refresh('one', first.refresh)).toThrow(StoreUnavailableError);
        expect(() => store.verify(first.access)).toThrow(StoreUnavailableError);
        expect(readFileSync(file, 'utf-8')).toBe(text);
        expect(store.client('two')).toBeUndefined();
        repairDisk();
        expect(store.verify(first.access)).toBeDefined();
        expect(store.refresh('one', first.refresh)).toBeDefined();
    });

    it('goes on when only the last use can\'t be saved', () => {
        const {access} = store.connect(app('one'), callback);
        store.verify(access);
        wait(HOUR);
        breakDisk();
        expect(store.verify(access)).toBeDefined();
        expect(logged()).toContain('last used');
    });

    it('blocks an app at once, and saves that as soon as it can', () => {
        const one = store.connect(app('one'), callback);
        const two = store.connect(app('two'), callback);
        const three = store.connect(app('three'), callback);
        const next = must(store.refresh('three', three.refresh));
        for (const {access} of [one, two, next]) store.verify(access);
        wait(61 * SECOND);
        breakDisk();
        expect(store.disconnect(store.list()[0]?.id ?? '')).toEqual({found: true, saved: false});
        expect(store.revoke('two', two.access)).toBe(false);
        expect(store.revoke('two', two.access)).toBe(false);   // asked again
        expect(store.refresh('three', three.refresh)).toBeUndefined();   // stolen
        for (const {access} of [one, two, next]) expect(store.verify(access)).toBeUndefined();
        expect(readFileSync(file, 'utf-8')).toContain('App one');
        wait(10 * SECOND);
        repairDisk();
        wait(10 * SECOND);
        expect(logged()).toContain('is saved now');
        restart();
        expect(store.list()).toEqual([]);
        expect(store.revoke('two', two.access)).toBe(true);
    });

    it('refuses everything while it is missing, and never makes a new one', () => {
        const {access} = store.connect(app('one'), callback);
        renameSync(file, `${file}.away`);
        wait(10 * SECOND);
        expect(store.available()).toBe(false);
        expect(() => store.verify(access)).toThrow(StoreUnavailableError);
        expect(() => store.connect(app('two'), callback)).toThrow(StoreUnavailableError);
        expect(readdirSync(dir)).toEqual(['connections.json.away']);
        renameSync(`${file}.away`, file);
        wait(10 * SECOND);
        expect(store.available()).toBe(true);
        expect(store.verify(access)).toBeDefined();
        expect(log).toHaveBeenCalledTimes(2);
    });

    it('belongs to the server that started last', () => {
        const {access} = store.connect(app('one'), callback);
        const newer = start();
        const text = readFileSync(file, 'utf-8');
        expect(() => store.connect(app('two'), callback)).toThrow(StoreUnavailableError);
        expect(() => store.verify(access)).toThrow(StoreUnavailableError);
        expect(() => store.disconnect(store.list()[0]?.id ?? '')).toThrow(StoreUnavailableError);
        expect(() => store.disconnect('x')).toThrow(StoreUnavailableError);
        wait(60 * SECOND);
        expect([store.available(), newer.available()]).toEqual([false, true]);
        expect(readFileSync(file, 'utf-8')).toBe(text);
        expect(logged()).toContain('restart this one');
        expect(newer.verify(access)).toBeDefined();
    });

    it('says nothing about tokens of the server that took over', () => {
        const first = store.connect(app('one'), callback);
        const newer = start();
        const second = must(newer.refresh('one', first.refresh));
        expect(store.available()).toBe(true);   // not noticed yet
        expect(() => store.refresh('one', second.refresh)).toThrow(StoreUnavailableError);
        expect(logged()).not.toContain('trying again');
    });

    it('doesn\'t claim to have revoked a token of the server that took over', () => {
        const first = store.connect(app('one'), callback);
        const newer = start();
        const second = must(newer.refresh('one', first.refresh));
        expect(store.available()).toBe(true);   // not noticed yet
        expect(() => store.revoke('one', second.refresh)).toThrow(StoreUnavailableError);
        expect(newer.verify(second.access)).toBeDefined();
    });

    it('notices another server within 10 seconds, without a write', () => {
        start();
        expect(store.available()).toBe(true);
        wait(10 * SECOND);
        expect(store.available()).toBe(false);
    });

    it('keeps every change when many come between the checks', () => {
        const all = Array.from({length: 20}, (_, i) => store.connect(app(`app${i}`), callback));
        const next = all.map((tokens, i) => {
            store.verify(tokens.access);
            wait(SECOND);
            return must(store.refresh(`app${i}`, tokens.refresh));
        });
        store.disconnect(store.list()[0]?.id ?? '');
        wait(10 * SECOND);
        expect(store.available()).toBe(true);
        restart();
        expect(next.map((t) => store.verify(t.access)?.clientId))
            .toEqual([undefined, ...all.slice(1).map((_, i) => `app${i + 1}`)]);
        expect(log).not.toHaveBeenCalled();
    });
});
