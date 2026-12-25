import type {OAuthClientInformationFull} from '@modelcontextprotocol/sdk/shared/auth.js';
import type {Response} from 'express';
import {expect, it} from 'vitest';

import {createOAuthProvider, finishLogin} from './oauth-provider.js';
import type {AppStore} from './oauth-provider.js';

// http-transport.spec.ts tests the sign-in over HTTP. These limits are out of reach there, because
// an address may only make a few requests.
const LIMIT = 1000;
const callback = 'https://client.test/callback';
const provider = createOAuthProvider({client: () => undefined} as unknown as AppStore);
const {clientsStore} = provider;

const app = (id: string): OAuthClientInformationFull =>
    ({client_id: id, redirect_uris: [callback]});

const openLogin = async (id: string): Promise<string> => {
    let html = '';
    const res = {
        set: () => res,
        type: () => res,
        send: (text: string) => { html = text; }
    };
    const params = {redirectUri: callback, codeChallenge: `challenge of ${id}`};
    await provider.authorize(app(id), params, res as unknown as Response);
    return /name="login" value="([^"]+)"/.exec(html)?.[1] ?? '';
};

const several = async <T>(count: number, make: (i: number) => T | Promise<T>): Promise<T[]> => {
    const made: T[] = [];
    for (let i = 0; i < count; i++) made.push(await make(i));
    return made;
};

it('keeps 1000 apps that have not signed in, and drops the oldest', async () => {
    await several(LIMIT, (i) => clientsStore.registerClient?.(app(`app ${i}`)));
    expect(await clientsStore.getClient('app 0')).toMatchObject({client_id: 'app 0'});
    await clientsStore.registerClient?.(app('one more'));
    expect(await clientsStore.getClient('app 0')).toBeUndefined();
    for (const id of ['app 1', `app ${LIMIT - 1}`, 'one more']) {
        expect(await clientsStore.getClient(id)).toMatchObject({client_id: id});
    }
});

it('keeps 1000 open logins, and drops the oldest', async () => {
    const logins = await several(LIMIT + 1, () => openLogin('a'));
    expect(finishLogin(logins[0] ?? '')).toBeNull();
    for (const kept of [logins[1], logins[LIMIT]]) {
        expect(finishLogin(kept ?? '')).toContain(`${callback}?code=`);
    }
});

it('keeps 1000 codes that are not used yet, and drops the oldest', async () => {
    const codes = await several(LIMIT + 1, async () => {
        const target = finishLogin(await openLogin('a'));
        return new URL(target ?? '').searchParams.get('code') ?? '';
    });
    const challenge = async (code = ''): Promise<string> =>
        await provider.challengeForAuthorizationCode(app('a'), code);
    await expect(async () => await challenge(codes[0])).rejects.toThrow('Invalid or expired');
    for (const kept of [codes[1], codes[LIMIT]]) {
        expect(await challenge(kept)).toBe('challenge of a');
    }
});
