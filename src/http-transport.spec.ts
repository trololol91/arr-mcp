import {createHash, randomBytes} from 'node:crypto';
import type * as nodeFs from 'node:fs';
import {existsSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import type {Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {openConnectionStore} from './connection-store.js';
import {runCommand} from './control.js';
import {createApp, startHttpServer} from './http-transport.js';
import type {AppStore} from './oauth-provider.js';
import {TOOL_COUNT} from './server.js';

const disk = vi.hoisted(() => ({full: false}));

// The pages are build output, so they are made up. The file with the connected apps is real.
vi.mock('node:fs', async (original) => {
    const fs = await original<typeof nodeFs>();
    return {
        ...fs,
        readFileSync: (path: string, encoding: 'utf-8') =>
            path.endsWith('.html') ? 'page' : fs.readFileSync(path, encoding),
        renameSync: (from: string, to: string) => {
            if (disk.full) throw new Error('made-up disk error');
            fs.renameSync(from, to);
        }
    };
});

const callback = 'https://client.test/callback';
let http: Server;
let base: string;
let dir: string;
let apps: AppStore;

const listen = async (app: ReturnType<typeof createApp>): Promise<void> => {
    await new Promise<void>((resolve) => {
        http = app.listen(0, '127.0.0.1', () => { resolve(); });
    });
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
};
const open = (): AppStore => openConnectionStore({dir, key: 'made-up-token'});

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    dir = mkdtempSync(join(tmpdir(), 'arr-mcp-'));
    apps = open();
    await listen(createApp(new URL('http://localhost'), apps));
});
afterEach(() => {
    disk.full = false;
    vi.useRealTimers();
    vi.restoreAllMocks();
    http.closeAllConnections();
    http.close();
    apps.close();
    rmSync(dir, {recursive: true});
});

const form = (path: string, fields: Record<string, string>): Promise<Response> =>
    fetch(base + path, {method: 'POST', body: new URLSearchParams(fields), redirect: 'manual'});

const registration = (details: object): Promise<Response> => fetch(`${base}/register`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({token_endpoint_auth_method: 'none', ...details})
});
const register = async (): Promise<string> => {
    const res = await registration({redirect_uris: [callback]});
    return (await res.json() as {client_id: string}).client_id;
};

const verifier = randomBytes(32).toString('base64url');
/** Opens the login page. An extra field that is undefined is left out. */
const authorize = (
    client: string, extra: Record<string, string | undefined> = {}
): Promise<Response> => {
    const fields = {
        client_id: client, redirect_uri: callback, response_type: 'code', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), ...extra
    };
    const query = new URLSearchParams(Object.entries(fields)
        .filter((field): field is [string, string] => field[1] !== undefined));
    return fetch(`${base}/authorize?${query.toString()}`, {redirect: 'manual'});
};

const loginId = async (client: string, extra?: Record<string, string>): Promise<string> => {
    const html = await (await authorize(client, extra)).text();
    return /name="login" value="([^"]+)"/.exec(html)?.[1] ?? '';
};

const codeOf = (res: Response): string => new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? '';

const exchange = (
    client: string,
    code: string,
    extra: Record<string, string> = {}
): Promise<Response> =>
    form('/token', {grant_type: 'authorization_code', client_id: client, code, code_verifier: verifier, redirect_uri: callback, ...extra});

interface Granted {access_token: string; refresh_token: string; expires_in: number}
const granted = async (res: Response): Promise<Granted> => {
    expect(res.status).toBe(200);
    return await res.json() as Granted;
};
const login = async (client: string): Promise<string> =>
    codeOf(await form('/oauth/submit', {login: await loginId(client), token: 'made-up-token'}));
const signIn = async (): Promise<Granted & {client: string}> => {
    const client = await register();
    return {client, ...await granted(await exchange(client, await login(client)))};
};
const refresh = (client: string, token: string): Promise<Response> =>
    form('/token', {grant_type: 'refresh_token', client_id: client, refresh_token: token});

const init = {jsonrpc: '2.0', id: 1, method: 'initialize', params: {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 't', version: '0'}
}};
const list = {jsonrpc: '2.0', id: 2, method: 'tools/list'};
const mcp = (body: unknown, {token = '', session = '', method = 'POST'} = {}): Promise<Response> => fetch(`${base}/mcp`, {
    method,
    headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(token && {Authorization: `Bearer ${token}`}),
        ...(session && {'mcp-session-id': session})
    },
    ...(method === 'POST' && {body: typeof body === 'string' ? body : JSON.stringify(body)})
});

describe('login', () => {
    it('gives tokens once, to the client that asked', async () => {
        const client = await register();
        const done = await form('/oauth/submit', {login: await loginId(client, {state: 's&1'}), token: 'made-up-token'});
        expect(done.status).toBe(302);
        const target = new URL(done.headers.get('location') ?? '');
        expect([target.origin + target.pathname, target.searchParams.get('state')]).toEqual([callback, 's&1']);

        const other = await register();
        expect((await exchange(other, codeOf(done))).status).toBe(400);
        const tokens = await granted(await exchange(client, codeOf(done)));
        expect(Object.keys(tokens).sort())
            .toEqual(['access_token', 'expires_in', 'refresh_token', 'token_type']);
        expect(tokens.expires_in).toBeGreaterThan(24 * 3600 - 10);
        expect((await mcp(list, {token: tokens.access_token})).status).toBe(200);
        expect((await exchange(client, codeOf(done))).status).toBe(400);
    });

    it('refuses a wrong access token and an unknown or used login', async () => {
        const client = await register();
        const login = await loginId(client);
        expect((await form('/oauth/submit', {login, token: 'wrong'})).status).toBe(401);
        expect((await form('/oauth/submit', {login})).status).toBe(401);
        expect((await form('/oauth/submit', {login: 'x', token: 'made-up-token'})).status).toBe(400);
        expect((await form('/oauth/submit', {token: 'made-up-token'})).status).toBe(400);
        expect((await form('/oauth/submit', {login, token: 'made-up-token'})).status).toBe(302);
        expect((await form('/oauth/submit', {login, token: 'made-up-token'})).status).toBe(400);
    });

    it('stops after ten failed logins per address, and does not count finished ones', async () => {
        const client = await register();
        const submit = async (token: string, address: string): Promise<number> => {
            const res = await fetch(`${base}/oauth/submit`, {
                method: 'POST',
                body: new URLSearchParams({login: await loginId(client), token}),
                headers: {'X-Forwarded-For': address},
                redirect: 'manual'
            });
            return res.status;
        };
        for (let i = 0; i < 11; i++) expect(await submit('made-up-token', '192.0.2.1')).toBe(302);
        for (let i = 0; i < 10; i++) expect(await submit('wrong', '192.0.2.1')).toBe(401);
        expect(await submit('made-up-token', '192.0.2.1')).toBe(429);
        expect(await submit('made-up-token', '192.0.2.2')).toBe(302);
    });

    it('refuses a login and a code that are too old', async () => {
        const client = await register();
        const old = await loginId(client);
        const done = await form('/oauth/submit', {login: await loginId(client), token: 'made-up-token'});
        vi.useFakeTimers({toFake: ['Date'], now: Date.now() + 11 * 60 * 1000});
        expect((await form('/oauth/submit', {login: old, token: 'made-up-token'})).status).toBe(400);
        expect((await exchange(client, codeOf(done))).status).toBe(400);
    });

    it('checks the verifier and the redirect address', async () => {
        const client = await register();
        const finish = async (): Promise<string> => codeOf(await form('/oauth/submit', {login: await loginId(client), token: 'made-up-token'}));
        expect((await exchange(client, await finish(), {code_verifier: 'x'.repeat(43)})).status).toBe(400);
        expect((await exchange(client, await finish(), {redirect_uri: 'https://other.test/'})).status).toBe(400);
        expect((await authorize(client, {redirect_uri: 'https://other.test/'})).status).toBe(400);
    });

    it('shows no login page to an app that is not registered', async () => {
        const res = await authorize('unknown');
        expect([res.status, res.headers.get('location')]).toEqual([400, null]);
        expect(await res.json()).toMatchObject({error: 'invalid_client'});
    });

    it.each([
        ['no challenge', {code_challenge: undefined}],
        ['no method', {code_challenge_method: undefined}],
        ['the plain method', {code_challenge_method: 'plain'}]
    ])('shows no login page to an app that sends %s', async (_name, extra) => {
        const res = await authorize(await register(), extra);
        expect(res.status).toBe(302);
        const target = new URL(res.headers.get('location') ?? '');
        expect(target.origin + target.pathname).toBe(callback);
        expect(target.searchParams.get('error')).toBe('invalid_request');
        expect(target.searchParams.has('code')).toBe(false);
    });

    it('gives no tokens for a code without its verifier', async () => {
        const client = await register();
        const code = await login(client);
        const res = await form('/token', {grant_type: 'authorization_code', client_id: client, code});
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({error: 'invalid_request'});
        expect(apps.list()).toEqual([]);
        await granted(await exchange(client, code));   // only the verifier was missing
    });

    it.each([
        [['javascript:alert(1)']], [['data:text/html,x']], [['vbscript:x']], [['not an address']],
        [['/callback']], [[callback, 'javascript:alert(1)']], [callback], [undefined],
        [['file:///made-up']], [[callback, 'blob:https://client.test/x']]
    ])('registers no app with the return addresses %j', async (addresses) => {
        const res = await registration({redirect_uris: addresses});
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({error: 'invalid_client_metadata'});
    });

    it.each([
        ['https://name@client.test:8443/callback', '<strong>client.test:8443</strong>'],
        ['http://127.0.0.1:4000/callback', '<strong>127.0.0.1:4000</strong>'],
        ['made-up:/callback', 'the app that opens <strong>made-up:/callback</strong>'],
        // These can pass the login on to a website, so all of the address is shown.
        ['made-up:https://other.test/x', 'the app that opens <strong>made-up:https://other.test/x</strong>'],
        ['intent://client.test/x?a=1#Intent;package=other;end', 'the app that opens <strong>intent://client.test/x?a=1#Intent;package=other;end</strong>'],
        ['made-up://client.test@other.test/x', 'the app that opens <strong>made-up://other.test/x</strong>'],
        ['made-up:https://client.test@other.test/x', 'the app that opens <strong>made-up:https://client.test@other.test/x</strong>'],
        ['made-up:client.test control. Not other.test/x', 'the app that opens <strong>made-up:client.test%20control.%20Not%20other.test/x</strong>'],
        [`made-up:/${'x'.repeat(500)}/other.test`, `the app that opens <strong>made-up:/${'x'.repeat(500)}/other.test</strong>`],
        ['made-up:/<b>', 'the app that opens <strong>made-up:/%3Cb%3E</strong>'],
        ['made-up:<b>"&', 'the app that opens <strong>made-up:&#60;b&#62;&#34;&#38;</strong>']
    ])('a login that goes to %s says so', async (address, shown) => {
        const res = await registration({redirect_uris: [address]});
        const {client_id: client} = await res.json() as {client_id: string};
        const html = await (await authorize(client, {redirect_uri: address})).text();
        expect(html).toContain(`to give ${shown} control of your arr stack`);
    });

    it('shows where the token goes and allows no scripts or frames', async () => {
        const res = await authorize(await register(), {state: '"><script>'});
        const html = await res.text();
        expect(html).toContain('<strong>client.test</strong>');
        expect(html).not.toContain('<script>');
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    });
});

describe('tokens', () => {
    it('are different for each app, and never MCP_AUTH_TOKEN', async () => {
        const [one, two] = [await signIn(), await signIn()];
        const next = await granted(await refresh(one.client, one.refresh_token));
        const all = [one, two, next].flatMap((t) => [t.access_token, t.refresh_token]);
        expect(new Set(all).size).toBe(6);
        const file = readFileSync(join(dir, 'connections.json'), 'utf-8');
        for (const token of all) {
            expect(token).not.toContain('made-up-token');
            expect(file).not.toContain(token);
        }
        expect(file).not.toContain('made-up-token');
        expect(apps.list()).toHaveLength(2);
    });

    it('are refreshed only for the app they were given to', async () => {
        const [one, two] = [await signIn(), await signIn()];
        for (const wrong of [two.refresh_token, one.access_token, 'made-up-token', 'x']) {
            const res = await refresh(one.client, wrong);
            expect([res.status, (await res.json() as {error: string}).error]).toEqual([400, 'invalid_grant']);
        }
        expect((await refresh('unknown', one.refresh_token)).status).toBe(400);
        const next = await granted(await refresh(one.client, one.refresh_token));
        // The answer was lost: the same pair again.
        const again = await granted(await refresh(one.client, one.refresh_token));
        expect(again).toMatchObject({
            access_token: next.access_token, refresh_token: next.refresh_token
        });
        expect((await mcp(list, {token: next.access_token})).status).toBe(200);
        expect((await mcp(list, {token: two.access_token})).status).toBe(200);
    });

    it('stop working for one app only when its old refresh token comes back', async () => {
        const [one, two] = [await signIn(), await signIn()];
        const next = await granted(await refresh(one.client, one.refresh_token));
        expect((await mcp(list, {token: next.access_token})).status).toBe(200);
        vi.useFakeTimers({toFake: ['Date'], now: Date.now() + 61 * 1000});
        expect((await refresh(one.client, one.refresh_token)).status).toBe(400);
        expect((await mcp(list, {token: next.access_token})).status).toBe(401);
        expect((await mcp(list, {token: two.access_token})).status).toBe(200);
    });

    it('expire after 24 hours, and a refresh goes on from there', async () => {
        const one = await signIn();
        vi.useFakeTimers({toFake: ['Date'], now: Date.now() + 24 * 3600 * 1000 + 1000});
        expect((await mcp(list, {token: one.access_token})).status).toBe(401);
        const next = await granted(await refresh(one.client, one.refresh_token));
        expect((await mcp(list, {token: next.access_token})).status).toBe(200);
    });

    it('survive a restart, and the app can still sign in again', async () => {
        const one = await signIn();
        http.closeAllConnections();
        http.close();
        apps.close();
        vi.resetModules();   // what was in memory is gone
        const fresh = await import('./http-transport.js');
        apps = open();
        await listen(fresh.createApp(new URL('http://localhost'), apps));
        expect((await mcp(list, {token: one.access_token})).status).toBe(200);
        const next = await granted(await refresh(one.client, one.refresh_token));
        apps.disconnect(apps.list()[0]?.id ?? '');
        expect((await mcp(list, {token: next.access_token})).status).toBe(401);
        const back = await granted(await exchange(one.client, await login(one.client)));
        expect((await mcp(list, {token: back.access_token})).status).toBe(200);
    });

    it('leave the registration to the store once the app is signed in', async () => {
        const client = await register();
        const fromStore = vi.spyOn(apps, 'client');
        const code = await login(client);
        const one = await granted(await exchange(client, code));
        expect(fromStore).not.toHaveBeenCalled();
        await granted(await refresh(client, one.refresh_token));
        expect(fromStore).toHaveBeenCalledWith(client);
        await granted(await exchange(client, await login(client)));
        expect(apps.list()).toHaveLength(1);
    });

    it('need no app secret, whatever the app asked for', async () => {
        const res = await registration({
            redirect_uris: [callback], client_secret: 'made-up-secret',
            token_endpoint_auth_method: 'client_secret_post'
        });
        const client = await res.json() as Record<string, string>;
        expect(client.token_endpoint_auth_method).toBe('none');
        expect(Object.keys(client).filter((k) => k.includes('secret'))).toEqual([]);
        const id = client.client_id ?? '';
        await granted(await exchange(id, await login(id)));
        expect(readFileSync(join(dir, 'connections.json'), 'utf-8')).not.toContain('secret');
    });
});

describe('/revoke', () => {
    const revoke = (client: string, token: string): Promise<Response> =>
        form('/revoke', {client_id: client, token});

    it('ends the connection of the app that asks, with either token', async () => {
        const other = await signIn();
        for (const kind of ['access_token', 'refresh_token'] as const) {
            const one = await signIn();
            expect((await revoke(one.client, one[kind])).status).toBe(200);
            expect((await mcp(list, {token: one.access_token})).status).toBe(401);
            expect((await refresh(one.client, one.refresh_token)).status).toBe(400);
        }
        expect((await mcp(list, {token: other.access_token})).status).toBe(200);
    });

    it('leaves other apps alone, and does not tell that their token exists', async () => {
        const [one, two] = [await signIn(), await signIn()];
        const answers = [await revoke(one.client, two.access_token), await revoke(one.client, 'x')];
        for (const res of answers) expect([res.status, await res.json()]).toEqual([200, {}]);
        expect((await revoke('unknown', two.access_token)).status).toBe(400);
        for (const {access_token: token} of [one, two]) {
            expect((await mcp(list, {token})).status).toBe(200);
        }
    });

    it('gives a server error until the end is saved, and blocks the app at once', async () => {
        const one = await signIn();
        await mcp(list, {token: one.access_token});
        disk.full = true;
        for (let i = 0; i < 2; i++) {
            expect((await revoke(one.client, one.access_token)).status).toBe(500);
        }
        expect((await mcp(list, {token: one.access_token})).status).toBe(401);
        disk.full = false;
        await signIn();   // any later save includes it
        expect((await revoke(one.client, one.access_token)).status).toBe(200);
    });
});

describe('a file that can\'t be used', () => {
    it('gives server errors, no tokens, and changes nothing', async () => {
        const one = await signIn();
        const client = await register();
        const code = await login(client);
        disk.full = true;
        const failed = [
            await exchange(client, code),
            await refresh(one.client, one.refresh_token),
            await mcp(list, {token: one.access_token})   // its first use can't be saved
        ];
        for (const res of failed) {
            expect(res.status).toBe(500);
            expect(await res.json()).toEqual({error: 'server_error', error_description: 'Temporarily unavailable'});
        }
        expect(vi.mocked(console.error).mock.calls.join('\n')).toContain('made-up disk error');
        disk.full = false;
        await granted(await exchange(client, code));
        await granted(await refresh(one.client, one.refresh_token));
        expect((await mcp(list, {token: one.access_token})).status).toBe(200);
    });

    it('answers 503 to everything until it is back', async () => {
        const one = await signIn();
        const file = join(dir, 'connections.json');
        renameSync(file, `${file}.away`);
        expect((await refresh(one.client, one.refresh_token)).status).toBe(500);   // notices it
        const all = [
            await fetch(`${base}/health`), await authorize(one.client), await refresh(one.client, one.refresh_token),
            await mcp(list, {token: one.access_token}), await mcp(list)
        ];
        expect(all.map((r) => r.status)).toEqual([503, 503, 503, 503, 503]);
        expect(existsSync(file)).toBe(false);
    });
});

describe('start', () => {
    const start = (port: string, folder = dir): Promise<Server> => {
        vi.stubEnv('MCP_PORT', port);
        vi.stubEnv('DATA_DIR', folder);
        vi.stubEnv('TMPDIR', dir);
        return startHttpServer();
    };

    it('uses the file in DATA_DIR', async () => {
        const folder = join(dir, 'new');
        const server = await start('0', folder);
        const {port} = server.address() as AddressInfo;
        expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
        expect(existsSync(join(folder, 'connections.json'))).toBe(true);
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    });

    it('listens on all interfaces without MCP_HOST', async () => {
        vi.stubEnv('MCP_HOST', undefined);
        const server = await start('0');
        // The second one is what Node takes on a computer without IPv6.
        expect(['::', '0.0.0.0']).toContain((server.address() as AddressInfo).address);
        await new Promise((resolve) => server.close(resolve));
    });

    it('listens only on the address in MCP_HOST, and logs it', async () => {
        vi.stubEnv('MCP_HOST', '127.0.0.1');
        const server = await start('0');
        expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
        expect(vi.mocked(console.error).mock.calls.join('\n')).toContain('listening on 127.0.0.1, port 0');
        await new Promise((resolve) => server.close(resolve));
    });

    it.each([
        ['', 'MCP_HOST must be an IP address, such as 127.0.0.1, not ""'],
        ['localhost', 'MCP_HOST must be an IP address, such as 127.0.0.1, not "localhost"'],
        ['127.0.0.1:3000', 'MCP_HOST must be an IP address, such as 127.0.0.1, not "127.0.0.1:3000"'],
        // Reserved for documents, so no computer has it.
        ['192.0.2.1', 'Can\'t listen on MCP_HOST 192.0.2.1, port 0: listen EADDRNOTAVAIL']
    ])('stops when MCP_HOST is %j, and leaves the folder alone', async (host, message) => {
        vi.stubEnv('MCP_HOST', host);
        const folder = join(dir, 'new');
        await expect(start('0', folder)).rejects.toThrow(message);
        expect(existsSync(folder)).toBe(false);
    });

    it('lets the command reach it, and runs on when that can\'t work', async () => {
        const run = async (): Promise<number> => await runCommand(['list'], () => undefined, () => undefined);
        const server = await start('0');
        expect(await run()).toBe(0);
        await new Promise((resolve) => server.close(resolve));
        expect(await run()).toBe(1);

        vi.stubEnv('TMPDIR', join(dir, 'connections.json'));
        const without = await startHttpServer();
        expect(vi.mocked(console.error).mock.calls.join('\n')).toContain('list and disconnect apps doesn\'t work');
        await new Promise((resolve) => without.close(resolve));
    });

    it('leaves the file to the running server when the port is in use', async () => {
        const running = await start('0');
        const {port} = running.address() as AddressInfo;
        const before = readFileSync(join(dir, 'connections.json'), 'utf-8');
        await expect(start(String(port))).rejects.toThrow('EADDRINUSE');
        expect(readFileSync(join(dir, 'connections.json'), 'utf-8')).toBe(before);
        await new Promise((resolve) => running.close(resolve));
    });

    it('stops when the folder can\'t be used', async () => {
        await expect(start('0', join(dir, 'connections.json', 'x'))).rejects.toThrow('Can\'t write to');
    });
});

describe('/mcp', () => {
    let token: string;
    beforeEach(async () => { token = (await signIn()).access_token; });

    it('answers a signed-in client without starting a session', async () => {
        const first = await mcp(init, {token});
        expect(first.status).toBe(200);
        expect(first.headers.get('mcp-session-id')).toBeNull();
        expect(await first.text()).toContain('"name":"arr-mcp"');
        const res = await mcp(list, {token});
        expect(res.status).toBe(200);
        expect(await res.text()).toContain('sonarr_list');
    });

    it('still answers an app that kept a session from an earlier version', async () => {
        const res = await mcp(list, {token, session: 'made-up-session'});
        expect(res.status).toBe(200);
        expect(await res.text()).toContain('sonarr_list');
    });

    it('gives apps that work at the same moment only their own answers', async () => {
        const real = fetch;
        const waiting: (() => void)[] = [];
        // The services answer only when both apps have asked, the last one first.
        vi.stubGlobal('fetch', async (input: string | URL, options?: RequestInit) => {
            const {hostname} = new URL(input);
            if (!hostname.endsWith('.test')) return await real(input, options);
            await new Promise<void>((resolve) => {
                waiting.push(resolve);
                if (waiting.length === 2) for (const go of waiting.splice(0).reverse()) go();
            });
            return new Response(JSON.stringify([{message: `from ${hostname}`}]));
        });
        const connect = async (): Promise<Client> => {
            const client = new Client({name: 't', version: '0'});
            await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
                requestInit: {headers: {Authorization: `Bearer ${token}`}}
            }));
            return client;
        };
        const [one, two] = await Promise.all([connect(), connect()]);
        for (let i = 0; i < 5; i++) {
            const answers = await Promise.all([
                one.callTool({name: 'sonarr_list', arguments: {type: 'health'}}, undefined, {timeout: 2000}),
                two.callTool({name: 'radarr_list', arguments: {type: 'health'}}, undefined, {timeout: 2000})
            ]);
            expect(answers.map((a) => /from \w+/.exec(JSON.stringify(a))?.[0])).toEqual(['from sonarr', 'from radarr']);
        }
    });

    it('refuses everyone else', async () => {
        // MCP_AUTH_TOKEN itself is only for signing in.
        for (const wrong of ['', 'wrong', 'made-up-token']) {
            const all = [
                await mcp(init, {token: wrong}), await mcp(list, {token: wrong}),
                await mcp('', {token: wrong, method: 'GET'}), await mcp('', {token: wrong, method: 'DELETE'})
            ];
            for (const res of all) {
                expect(res.status).toBe(401);
                expect(res.headers.get('www-authenticate'))
                    .toContain('resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"');
            }
        }
        const metadata = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
        expect(await metadata.json()).toMatchObject({
            resource: 'http://localhost/mcp', authorization_servers: ['http://localhost/']
        });
    });

    it('refuses a request that is too large', async () => {
        const large = {...list, params: {text: 'x'.repeat(1024 * 1024)}};
        const res = await mcp(large, {token});
        expect(res.status).toBe(413);
        expect(await res.json()).toEqual({error: 'Request too large'});
        expect((await mcp(large, {token: 'wrong'})).status).toBe(401);
        const almost = {...list, params: {text: 'x'.repeat(1000 * 1000)}};
        expect((await mcp(almost, {token})).status).toBe(200);
    });

    it('says nothing about internals when a request fails', async () => {
        const encoded = await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: {Authorization: `Bearer ${token}`, 'Content-Encoding': 'made-up'},
            body: '{}'
        });
        expect(encoded.status).toBe(415);
        expect(await encoded.json()).toEqual({error: 'Request failed'});

        vi.stubEnv('MCP_AUTH_TOKEN', '');
        const broken = await form('/oauth/submit', {login: 'x', token: 'x'});
        expect(broken.status).toBe(500);
        expect(await broken.json()).toEqual({error: 'Request failed'});
    });

    it('explains requests it cannot use', async () => {
        expect((await mcp('{', {token})).status).toBe(400);
        expect((await mcp('', {token})).status).toBe(400);
        expect((await mcp({text: 'not a message'}, {token})).status).toBe(400);
        for (const method of ['GET', 'DELETE', 'PUT']) {
            const res = await mcp('', {token, method});
            expect([res.status, res.headers.get('allow')]).toEqual([405, 'POST']);
        }
    });
});

it('reports its health without a token', async () => {
    const res = await fetch(`${base}/health`);
    expect(await res.json()).toEqual({status: 'ok', tools: TOOL_COUNT});
});
