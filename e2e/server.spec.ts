import {writeFileSync} from 'node:fs';

import {auth} from '@modelcontextprotocol/sdk/client/auth.js';
import type {OAuthClientProvider} from '@modelcontextprotocol/sdk/client/auth.js';
import {expect, test} from '@playwright/test';

import {ADDRESS, APPS_FILE, caller, connect, FAKES, received, signIn, TOKEN} from './helpers.ts';

test('signs in through the browser like a chat app does', async ({page}) => {
    // Only what the SDK's client needs, kept in memory.
    interface Tokens {access_token: string; refresh_token: string}
    interface Saved {client?: object; tokens?: Tokens; verifier?: string; url?: URL}
    const saved: Saved = {};
    const provider = {
        redirectUrl: `${FAKES}/callback`,
        clientMetadata: {redirect_uris: [`${FAKES}/callback`], token_endpoint_auth_method: 'none'},
        state: () => 'made-up-state',
        clientInformation: () => saved.client,
        saveClientInformation: (client: object) => { saved.client = client; },
        tokens: () => saved.tokens,
        saveTokens: (tokens: Tokens) => { saved.tokens = tokens; },
        redirectToAuthorization: (url: URL) => { saved.url = url; },
        saveCodeVerifier: (verifier: string) => { saved.verifier = verifier; },
        codeVerifier: () => saved.verifier
    } as unknown as OAuthClientProvider;

    expect(await auth(provider, {serverUrl: `${ADDRESS}/mcp`})).toBe('REDIRECT');
    await page.goto(saved.url?.toString() ?? '');
    await expect(page.getByText('127.0.0.1:4000')).toBeVisible();
    await page.getByPlaceholder('Access token').fill('wrong');
    await page.getByRole('button', {name: 'Connect'}).click();
    await expect(page.getByText('Invalid token')).toBeVisible();

    await page.goBack();
    await page.getByPlaceholder('Access token').fill(TOKEN);
    await page.getByRole('button', {name: 'Connect'}).click();
    await page.waitForURL(`${FAKES}/callback?**`);
    const query = new URL(page.url()).searchParams;
    expect(query.get('state')).toBe('made-up-state');

    const authorizationCode = query.get('code') ?? '';
    expect(await auth(provider, {serverUrl: `${ADDRESS}/mcp`, authorizationCode})).toBe('AUTHORIZED');
    const first = saved.tokens;
    if (!first) throw new Error('no tokens');
    expect(Object.values(first).includes(TOKEN)).toBe(false);

    // It has a refresh token now, so it needs no browser any more.
    expect(await auth(provider, {serverUrl: `${ADDRESS}/mcp`})).toBe('AUTHORIZED');
    expect(saved.tokens?.access_token === first.access_token).toBe(false);
    for (const {access_token: access, refresh_token: refresh} of [first, saved.tokens ?? first]) {
        const client = await connect({client: '', access, refresh});
        expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    }
});

test('refuses a client without a token of its own', async () => {
    const list = {jsonrpc: '2.0', id: 1, method: 'tools/list'};
    for (const headers of [{}, {Authorization: 'Bearer wrong'}, {Authorization: `Bearer ${TOKEN}`}] as Record<string, string>[]) {
        const init = {...list, method: 'initialize', params: {
            protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'x', version: '0'}
        }};
        const res = await fetch(`${ADDRESS}/mcp`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
                ...headers
            },
            body: JSON.stringify(init)
        });
        expect(res.status).toBe(401);
    }
});

test('reaches every service with its own key', async () => {
    const client = await connect();
    const call = caller(client);
    const {tools} = await client.listTools();
    const {tools: count} = await (await fetch(`${ADDRESS}/health`)).json() as {tools: number};
    expect(tools).toHaveLength(count);

    const reads: [string, Record<string, unknown>, string][] = [
        ['sonarr_list', {type: 'health'}, 'made up by sonarr'],
        ['radarr_list', {type: 'health'}, 'made up by radarr'],
        ['qbt_list_torrents', {}, 'made up'],
        ['seerr_search', {query: 'x'}, '"mediaType": "tv"'],
        ['tmdb_discover_movie', {}, 'Movie 10'],
        ['anilist_discover', {type: 'trending'}, 'Anime 3'],
        ['anilist_search', {query: 'x'}, 'Anime 3']
    ];
    for (const [name, args, text] of reads) {
        const result = await call(name, args);
        expect(result.content[0]?.text, name).toContain(text);
        expect(result.isError, name).toBeFalsy();
    }

    await call('sonarr_search_episode', {episodeId: 4242});
    expect(await received()).toContain(
        'POST /sonarr/api/v3/command {"name":"EpisodeSearch","episodeIds":[4242]}'
    );
    const failed = await call('sonarr_list', {type: 'tags'});
    expect(failed.isError).toBe(true);
    expect(failed.content[0]?.text).toContain('404');
});

test('two apps working at the same time get only their own answers', async () => {
    const [one, two] = (await Promise.all([connect(), connect()])).map(caller);
    if (!one || !two) throw new Error('not connected');
    for (let i = 0; i < 20; i++) {
        const answers = await Promise.all([one('sonarr_list', {type: 'health'}), two('radarr_list', {type: 'health'})]);
        expect(answers.map((a) => /made up by \w+/.exec(a.content[0]?.text ?? '')?.[0]))
            .toEqual(['made up by sonarr', 'made up by radarr']);
    }
});

test('connects two apps that replaced.spec.ts uses in the next container', async () => {
    const apps = {stays: await signIn('stays'), leaves: await signIn('leaves')};
    for (const app of Object.values(apps)) await connect(app);
    writeFileSync(APPS_FILE, JSON.stringify(apps));
});
