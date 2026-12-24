import {createHash, randomBytes} from 'node:crypto';
import type {Server} from 'node:http';
import type {AddressInfo} from 'node:net';

import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {createApp} from './http-transport.js';
import {TOOL_COUNT} from './server.js';

vi.mock('node:fs', () => ({readFileSync: () => 'page'}));

const callback = 'https://client.test/callback';
let http: Server;
let base: string;

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = createApp(new URL('http://localhost'));
    await new Promise<void>((resolve) => {
        http = app.listen(0, '127.0.0.1', () => { resolve(); });
    });
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    http.closeAllConnections();
    http.close();
});

const form = (path: string, fields: Record<string, string>): Promise<Response> =>
    fetch(base + path, {method: 'POST', body: new URLSearchParams(fields), redirect: 'manual'});

const register = async (): Promise<string> => {
    const res = await fetch(`${base}/register`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({redirect_uris: [callback], token_endpoint_auth_method: 'none'})
    });
    return (await res.json() as {client_id: string}).client_id;
};

const verifier = randomBytes(32).toString('base64url');
const authorize = (client: string, extra: Record<string, string> = {}): Promise<Response> => {
    const query = new URLSearchParams({
        client_id: client, redirect_uri: callback, response_type: 'code', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), ...extra
    });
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

describe('login', () => {
    it('gives the token once, to the client that asked', async () => {
        const client = await register();
        const done = await form('/oauth/submit', {login: await loginId(client, {state: 's&1'}), token: 'made-up-token'});
        expect(done.status).toBe(302);
        const target = new URL(done.headers.get('location') ?? '');
        expect([target.origin + target.pathname, target.searchParams.get('state')]).toEqual([callback, 's&1']);

        const other = await register();
        expect((await exchange(other, codeOf(done))).status).toBe(400);
        const answer = await exchange(client, codeOf(done));
        expect(await answer.json()).toEqual({access_token: 'made-up-token', token_type: 'bearer'});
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

    it('never answers a refresh request with a token', async () => {
        const client = await register();
        const res = await form('/token', {grant_type: 'refresh_token', client_id: client, refresh_token: 'anything'});
        expect(res.status).toBe(400);
        expect(await res.text()).not.toContain('made-up-token');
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

describe('/mcp', () => {
    const init = {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 't', version: '0'}}};
    const list = {jsonrpc: '2.0', id: 2, method: 'tools/list'};
    const mcp = (body: unknown, {token = 'made-up-token', session = '', method = 'POST'} = {}): Promise<Response> => fetch(`${base}/mcp`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            ...(token && {Authorization: `Bearer ${token}`}),
            ...(session && {'mcp-session-id': session})
        },
        ...(method === 'POST' && {body: typeof body === 'string' ? body : JSON.stringify(body)})
    });

    it('answers a signed-in client without starting a session', async () => {
        const first = await mcp(init);
        expect(first.status).toBe(200);
        expect(first.headers.get('mcp-session-id')).toBeNull();
        expect(await first.text()).toContain('"name":"arr-mcp"');
        const res = await mcp(list);
        expect(res.status).toBe(200);
        expect(await res.text()).toContain('sonarr_get_queue');
    });

    it('still answers an app that kept a session from an earlier version', async () => {
        const res = await mcp(list, {session: 'made-up-session'});
        expect(res.status).toBe(200);
        expect(await res.text()).toContain('sonarr_get_queue');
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
                requestInit: {headers: {Authorization: 'Bearer made-up-token'}}
            }));
            return client;
        };
        const [one, two] = await Promise.all([connect(), connect()]);
        for (let i = 0; i < 5; i++) {
            const answers = await Promise.all([
                one.callTool({name: 'sonarr_get_health', arguments: {}}, undefined, {timeout: 2000}),
                two.callTool({name: 'radarr_get_health', arguments: {}}, undefined, {timeout: 2000})
            ]);
            expect(answers.map((a) => /from \w+/.exec(JSON.stringify(a))?.[0])).toEqual(['from sonarr', 'from radarr']);
        }
    });

    it('refuses everyone else', async () => {
        for (const token of ['', 'wrong']) {
            expect((await mcp(init, {token})).status).toBe(401);
            expect((await mcp(list, {token})).status).toBe(401);
            expect((await mcp('', {token, method: 'GET'})).status).toBe(401);
            expect((await mcp('', {token, method: 'DELETE'})).status).toBe(401);
        }
    });

    it('refuses a request that is too large', async () => {
        const large = {...list, params: {text: 'x'.repeat(1024 * 1024)}};
        const res = await mcp(large);
        expect(res.status).toBe(413);
        expect(await res.json()).toEqual({error: 'Request too large'});
        expect((await mcp(large, {token: 'wrong'})).status).toBe(401);
        const almost = {...list, params: {text: 'x'.repeat(1000 * 1000)}};
        expect((await mcp(almost)).status).toBe(200);
    });

    it('says nothing about internals when a request fails', async () => {
        const encoded = await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: {Authorization: 'Bearer made-up-token', 'Content-Encoding': 'made-up'},
            body: '{}'
        });
        expect(encoded.status).toBe(415);
        expect(await encoded.json()).toEqual({error: 'Request failed'});

        vi.stubEnv('MCP_AUTH_TOKEN', '');
        const broken = await mcp(list);
        expect(broken.status).toBe(500);
        expect(await broken.json()).toEqual({error: 'Request failed'});
    });

    it('explains requests it cannot use', async () => {
        expect((await mcp('{')).status).toBe(400);
        expect((await mcp('')).status).toBe(400);
        expect((await mcp({text: 'not a message'})).status).toBe(400);
        for (const method of ['GET', 'DELETE', 'PUT']) {
            const res = await mcp('', {method});
            expect([res.status, res.headers.get('allow')]).toEqual([405, 'POST']);
        }
    });
});

it('reports its health without a token', async () => {
    const res = await fetch(`${base}/health`);
    expect(await res.json()).toEqual({status: 'ok', tools: TOOL_COUNT});
});
