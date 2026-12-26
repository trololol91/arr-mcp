import {createHash, randomBytes, randomInt} from 'node:crypto';

import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {FrameLocator, Page} from '@playwright/test';

export const ADDRESS = 'http://127.0.0.1:3000';
export const FAKES = 'http://127.0.0.1:4000';
export const TOKEN = process.env.MCP_AUTH_TOKEN ?? '';
const state = process.env.E2E_STATE ?? '';
if (state === '') throw new Error('E2E_STATE is not set: run scripts/e2e.sh');
/** The two apps that server.spec.ts leaves for replaced.spec.ts, with their tokens. */
export const APPS_FILE = `${state}/apps.json`;

export interface Result {content: {type: string; text: string}[]; isError?: boolean}
export type CallTool = (name: string, args?: Record<string, unknown>) => Promise<Result>;

export interface App {client: string; access: string; refresh: string}

const CALLBACK = `${FAKES}/callback`;

/** Asks for tokens, with a code or a refresh token. */
export const tokens = async (client: string, fields: Record<string, string>): Promise<App> => {
    const res = await fetch(`${ADDRESS}/token`, {
        method: 'POST', body: new URLSearchParams({client_id: client, ...fields})
    });
    if (!res.ok) throw new Error(`no tokens: ${res.status}`);
    const body = await res.json() as {access_token: string; refresh_token: string};
    return {client, access: body.access_token, refresh: body.refresh_token};
};

/** Signs in as a new app, without a browser. server.spec.ts does it with one. */
export const signIn = async (name = 'e2e'): Promise<App> => {
    // Registrations are limited per address, and every test needs one.
    const from = {'X-Forwarded-For': `198.51.100.${randomInt(1, 255)}`};
    const registered = await fetch(`${ADDRESS}/register`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...from},
        body: JSON.stringify({redirect_uris: [CALLBACK], client_name: name})
    });
    const {client_id: client} = await registered.json() as {client_id: string};
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
        client_id: client, redirect_uri: CALLBACK, response_type: 'code', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url')
    });
    const page = await (await fetch(`${ADDRESS}/authorize?${query.toString()}`)).text();
    const login = /name="login" value="([^"]+)"/.exec(page)?.[1] ?? '';
    const done = await fetch(`${ADDRESS}/oauth/submit`, {
        method: 'POST', body: new URLSearchParams({login, token: TOKEN}), redirect: 'manual'
    });
    const code = new URL(done.headers.get('location') ?? '').searchParams.get('code') ?? '';
    return await tokens(client, {
        grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK
    });
};

export const connect = async (app?: App): Promise<Client> => {
    const {access} = app ?? await signIn();
    const client = new Client({name: 'e2e', version: '0'});
    await client.connect(new StreamableHTTPClientTransport(new URL(`${ADDRESS}/mcp`), {
        requestInit: {headers: {Authorization: `Bearer ${access}`}}
    }));
    return client;
};

export const caller = (client: Client): CallTool => async (name, args = {}) =>
    await client.callTool({name, arguments: args}) as Result;

/** What the stand-ins received, as "METHOD /path body". */
export const received = async (): Promise<string[]> => {
    const calls = await (await fetch(`${FAKES}/calls`)).json() as Record<string, string>[];
    return calls.map((c) => `${c.method} ${c.path} ${c.body}`);
};

/** The chat app's side of a UI tool: answers the page in the iframe and passes its calls on. */
const host = (html: string, args: string, result: string, theme: string): string => `<!DOCTYPE html>
<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100%;height:100vh"></iframe>
<script>
const frame = document.querySelector('iframe');
const send = (message) => frame.contentWindow.postMessage({jsonrpc: '2.0', ...message}, '*');
window.addEventListener('message', async ({data, source}) => {
    if (source !== frame.contentWindow) return;
    if (data.method === 'ui/initialize') {
        send({id: data.id, result: {
            protocolVersion: data.params.protocolVersion, hostInfo: {name: 'e2e', version: '0'},
            hostCapabilities: {serverTools: {}}, hostContext: {theme: '${theme}'}
        }});
    } else if (data.method === 'ui/notifications/initialized') {
        send({method: 'ui/notifications/tool-input', params: {arguments: ${args}}});
        send({method: 'ui/notifications/tool-result', params: ${result}});
    } else if (data.method === 'tools/call') {
        send({id: data.id, result: await window.callTool(data.params.name, data.params.arguments)});
    }
});
frame.srcdoc = ${html};
</script></body>`;

const literal = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c');

/** Runs a UI tool the way a chat app does, and shows its page. `calls`: the tools that it runs. */
export const openUi = async (
    page: Page, client: Client, name: string, args: Record<string, unknown> = {},
    theme: 'light' | 'dark' = 'light'
): Promise<{ui: FrameLocator; calls: string[]}> => {
    const {tools} = await client.listTools();
    const ui = tools.find((t) => t.name === name)?._meta?.ui as {resourceUri: string};
    const {contents} = await client.readResource({uri: ui.resourceUri});
    const html = (contents[0] as {text: string}).text;
    const call = caller(client);
    const calls: string[] = [];
    await page.exposeFunction('callTool', (...[tool, given]: Parameters<CallTool>) => {
        calls.push(`${tool} ${JSON.stringify(given)}`);
        return call(tool, given);
    });
    const result = literal(await call(name, args));
    await page.setContent(host(literal(html), literal(args), result, theme));
    return {ui: page.frameLocator('iframe'), calls};
};

/** The buttons and fields that can't be seen without scrolling sideways, and where they are. */
export const offScreen = async (page: Page, ui: FrameLocator): Promise<string[]> => {
    const width = page.viewportSize()?.width ?? 0;
    const off: string[] = [];
    for (const control of await ui.locator('button, input').all()) {
        const box = await control.boundingBox();
        if (box && box.x >= 0 && box.x + box.width <= width) continue;
        const text = await control.textContent();
        const name = text === '' ? await control.getAttribute('id') : text;
        const place = box ? `${Math.round(box.x)} to ${Math.round(box.x + box.width)}` : 'not shown';
        off.push(`${name}: ${place}`);
    }
    return off;
};
