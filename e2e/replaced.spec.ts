import {readFileSync} from 'node:fs';

import {expect, test} from '@playwright/test';

import {caller, connect, tokens} from './helpers.ts';
import type {App} from './helpers.ts';

// scripts/e2e.sh runs this after the other tests, against a new container with the same volume.
test('an app stays signed in when the container is replaced', async () => {
    const app = JSON.parse(readFileSync('/state/app.json', 'utf-8')) as App;
    const before = await caller(await connect(app))('sonarr_get_health');
    expect(before.content[0]?.text).toContain('made up by sonarr');
    const next = await tokens(app.client, {grant_type: 'refresh_token', refresh_token: app.refresh});
    const after = await caller(await connect(next))('sonarr_get_health');
    expect(after.content[0]?.text).toContain('made up by sonarr');
});
