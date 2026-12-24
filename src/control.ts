import {lstatSync, mkdirSync, rmSync} from 'node:fs';
import {createServer, request} from 'node:http';
import type {Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {StoreUnavailableError} from './connection-store.js';
import type {ConnectedApp, ConnectionStore, Registration} from './connection-store.js';

// The command that lists and disconnects apps, and the server's side of it. They talk through a
// socket file that only the server's user can reach, so nothing new is open to the network and only
// the server writes the file with the apps.

const TIMEOUT = 10_000;
const MAX_NAME = 60;
const MAX_HOST = 80;
const MAX_ADDRESS = 120;

const USAGE = `Usage:
  connections.js list
  connections.js disconnect <id>
  connections.js disconnect --all`;

/** Not in DATA_DIR, which another server could share. The port tells servers apart. */
const folder = (): string => join(tmpdir(), `arr-mcp-${process.env.MCP_PORT ?? '3000'}`);
const socket = (): string => join(folder(), 'control.sock');

interface Ended {count: number; saved: boolean}

/** Refuses a folder that somebody else made or can reach, for example before the server started. */
const checkFolder = (): void => {
    const stat = lstatSync(folder());
    if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) {
        throw new Error(`${folder()} must be a folder that only this user can open`);
    }
};

type Apps = Pick<ConnectionStore<Registration>, 'list' | 'disconnect' | 'disconnectAll'>;

const answer = (apps: Apps, method = '', id = ''): ConnectedApp[] | Ended | undefined => {
    if (method === 'GET' && !id) return apps.list();
    if (method !== 'DELETE') return undefined;
    if (!id) return apps.disconnectAll();
    const {found, saved} = apps.disconnect(id);
    return {count: found ? 1 : 0, saved};
};

/** Listens for the command. Call it once the server has its port: it replaces a leftover socket. */
export const startControl = async (apps: Apps): Promise<Server> => {
    mkdirSync(folder(), {recursive: true, mode: 0o700});
    checkFolder();
    rmSync(socket(), {force: true});
    const server = createServer((req, res) => {
        const reply = (status: number, body: object): void => {
            res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(body));
        };
        try {
            const result = answer(apps, req.method, decodeURIComponent((req.url ?? '').slice(1)));
            if (result) reply(200, result);
            else reply(400, {error: 'Unknown command'});
        } catch (err) {
            const known = err instanceof StoreUnavailableError;
            if (!known) console.error('[arr-mcp] The command failed:', err);
            reply(known ? 503 : 500, {error: known
                ? 'This server can\'t use its file with the connected apps now. Its log says why. If '
                    + 'another server uses the file, run the command there.'
                : 'The command failed. The log of the server says why.'});
        }
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(socket(), resolve);
    });
    return server;
};

const explain = (err: unknown): Error => {
    const {code} = err as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ECONNREFUSED') {
        return new Error('No server found. Run this where the server runs, as the same user and with '
            + 'the same MCP_PORT. If it does run, its log says why the command doesn\'t work.');
    }
    return err instanceof Error ? err : new Error(String(err));
};

const ask = (method: string, id = ''): Promise<unknown> => new Promise((resolve, reject) => {
    const req = request({
        socketPath: socket(), method, path: `/${encodeURIComponent(id)}`, timeout: TIMEOUT
    }, (res) => {
        let text = '';
        res.setEncoding('utf-8');
        res.on('error', reject);
        res.on('data', (chunk: string) => { text += chunk; });
        res.on('end', () => {
            try {
                const body = JSON.parse(text) as {error?: string};
                if (res.statusCode === 200) resolve(body);
                else reject(new Error(body.error ?? 'The command failed'));
            } catch (err) {
                reject(err instanceof Error ? err : new Error('The command failed'));
            }
        });
    });
    req.on('timeout', () => { req.destroy(new Error('The server doesn\'t answer')); });
    req.on('error', reject);
    req.end();
});

/** An app chooses this text: nothing in it may move the cursor, hide or reorder other text. */
const clean = (text: string, max: number): string => {
    // One space at most: two separate the columns, so more could fake one.
    const line = text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
    const visible = [...line];
    return visible.length > max ? `${visible.slice(0, max - 1).join('')}…` : visible.join('');
};

/**
 * Without a user name in front of the host, which could look like the host itself. The end of a
 * long host always stays: it shows whose it is.
 */
const address = (redirectUri: string): string => {
    if (!URL.canParse(redirectUri)) return clean(redirectUri, MAX_ADDRESS);
    const url = new URL(redirectUri);
    url.username = url.password = url.search = url.hash = '';
    const {href, host, protocol} = url;
    if (host.length <= MAX_HOST) return clean(href, MAX_ADDRESS);
    const path = href.slice(`${protocol}//${host}`.length);
    return clean(`${protocol}//…${host.slice(1 - MAX_HOST)}${path}`, MAX_ADDRESS);
};

const date = (time: number): string =>
    `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const table = (apps: ConnectedApp[]): string => {
    const rows = [
        ['ID', 'SIGNED IN', 'LAST USED', 'RETURN ADDRESS', 'NAME (chosen by the app)'],
        ...apps.map((app) => [
            app.id, date(app.signedInAt), date(app.lastUsedAt),
            address(app.redirectUri), JSON.stringify(clean(app.name, MAX_NAME))
        ])
    ];
    const width = (column: number): number =>
        Math.max(...rows.map((row) => row[column]?.length ?? 0));
    return rows
        .map((row) => row.map((cell, i) => cell.padEnd(width(i))).join('  ').trimEnd())
        .join('\n');
};

/** Runs the command and returns its exit code: 1 when it failed, 2 when it was typed wrong. */
export const runCommand = async (
    args: string[], out: (text: string) => void, fail: (text: string) => void
): Promise<number> => {
    const [command, id, ...rest] = args;
    const list = command === 'list' && id === undefined;
    const disconnect = command === 'disconnect' && !!id && (id === '--all' || !id.startsWith('-'));
    if ((!list && !disconnect) || rest.length > 0) {
        fail(USAGE);
        return 2;
    }
    try {
        checkFolder();
        if (list) {
            const apps = await ask('GET') as ConnectedApp[];
            out(apps.length > 0 ? table(apps) : 'No app is connected.');
            return 0;
        }
        const all = id === '--all';
        const {count, saved} = await ask('DELETE', all ? '' : id) as Ended;
        if (count > 0) out(`Disconnected: ${count} ${count === 1 ? 'app' : 'apps'}.`);
        else if (all) out('No app is connected.');
        else fail('No connected app has this ID. See: connections.js list');
        if (!saved) {
            fail('A disconnect isn\'t saved yet. The app is blocked, but a restart now would bring it '
                + 'back. The server tries again every 10 seconds; its log says when it worked.');
        }
        return saved && (all || count > 0) ? 0 : 1;
    } catch (err) {
        fail(explain(err).message);
        return 1;
    }
};
