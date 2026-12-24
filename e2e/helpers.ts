import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {FrameLocator, Page} from '@playwright/test';

export const ADDRESS = 'http://127.0.0.1:3000';
export const FAKES = 'http://127.0.0.1:4000';
export const TOKEN = process.env.MCP_AUTH_TOKEN ?? '';

export interface Result {content: {type: string; text: string}[]; isError?: boolean}
export type CallTool = (name: string, args?: Record<string, unknown>) => Promise<Result>;

export const connect = async (): Promise<Client> => {
    const client = new Client({name: 'e2e', version: '0'});
    await client.connect(new StreamableHTTPClientTransport(new URL(`${ADDRESS}/mcp`), {
        requestInit: {headers: {Authorization: `Bearer ${TOKEN}`}}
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
const host = (html: string, args: string, result: string): string => `<!DOCTYPE html>
<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100%;height:100vh"></iframe>
<script>
const frame = document.querySelector('iframe');
const send = (message) => frame.contentWindow.postMessage({jsonrpc: '2.0', ...message}, '*');
window.addEventListener('message', async ({data, source}) => {
    if (source !== frame.contentWindow) return;
    if (data.method === 'ui/initialize') {
        send({id: data.id, result: {
            protocolVersion: data.params.protocolVersion, hostInfo: {name: 'e2e', version: '0'},
            hostCapabilities: {serverTools: {}}, hostContext: {theme: 'light'}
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

/** Runs a UI tool the way a chat app does, and shows its page. */
export const openUi = async (
    page: Page, client: Client, name: string, args: Record<string, unknown> = {}
): Promise<FrameLocator> => {
    const {tools} = await client.listTools();
    const ui = tools.find((t) => t.name === name)?._meta?.ui as {resourceUri: string};
    const {contents} = await client.readResource({uri: ui.resourceUri});
    const html = (contents[0] as {text: string}).text;
    const call = caller(client);
    await page.exposeFunction('callTool', call);
    await page.setContent(host(literal(html), literal(args), literal(await call(name, args))));
    return page.frameLocator('iframe');
};
