import {readFileSync} from 'node:fs';

import {expect, test} from '@playwright/test';

import {APPS_FILE, caller, connect, tokens} from './helpers.ts';
import type {App} from './helpers.ts';

// scripts/e2e.sh runs this after the other tests: it disconnects the app "leaves" with the command,
// then replaces the container (without Docker: the process) and keeps the volume.
const apps = (): Record<'stays' | 'leaves', App> =>
    JSON.parse(readFileSync(APPS_FILE, 'utf-8')) as Record<'stays' | 'leaves', App>;

test('an app stays signed in when the container is replaced', async () => {
    const app = apps().stays;
    const before = await caller(await connect(app))('sonarr_list', {type: 'health'});
    expect(before.content[0]?.text).toContain('made up by sonarr');
    const next = await tokens(app.client, {grant_type: 'refresh_token', refresh_token: app.refresh});
    const after = await caller(await connect(next))('sonarr_list', {type: 'health'});
    expect(after.content[0]?.text).toContain('made up by sonarr');
});

test('a disconnected app stays out', async () => {
    const app = apps().leaves;
    await expect(connect(app)).rejects.toThrow('invalid_token');
    await expect(tokens(app.client, {grant_type: 'refresh_token', refresh_token: app.refresh}))
        .rejects.toThrow('no tokens: 400');
});
