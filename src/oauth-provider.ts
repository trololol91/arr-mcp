import {createHash, randomUUID, timingSafeEqual} from 'node:crypto';

import {
    InvalidClientMetadataError, InvalidGrantError, InvalidTokenError, ServerError
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type {OAuthServerProvider} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type {OAuthClientInformationFull, OAuthTokens} from '@modelcontextprotocol/sdk/shared/auth.js';
import type {AuthInfo} from '@modelcontextprotocol/sdk/server/auth/types.js';
import type {Response} from 'express';

import type {ConnectionStore, Tokens} from './connection-store.js';

/**
 * A checked /authorize request that waits for the access token to be entered.
 * Kept here, never sent to the browser.
 */
interface LoginRequest {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    state?: string;
    expiresAt: number;
}

const LOGIN_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 1000;

/** Registered, but not signed in yet. The store keeps the others. */
const clients = new Map<string, OAuthClientInformationFull>();
const logins = new Map<string, LoginRequest>();
const codes = new Map<string, LoginRequest>();

/** Adds an entry, dropping expired and then the oldest ones: anyone may open the login page. */
const store = (map: Map<string, LoginRequest>, key: string, entry: LoginRequest): void => {
    for (const [k, v] of map) if (v.expiresAt < Date.now()) map.delete(k);
    for (const k of map.keys()) {
        if (map.size < MAX_ENTRIES) break;
        map.delete(k);
    }
    map.set(key, entry);
};

const live = (map: Map<string, LoginRequest>, key: string): LoginRequest | undefined => {
    const entry = map.get(key);
    return entry && entry.expiresAt >= Date.now() ? entry : undefined;
};

const authToken = (): string => {
    const t = process.env.MCP_AUTH_TOKEN;
    if (!t) throw new Error('MCP_AUTH_TOKEN is not set');
    return t;
};

/** Whether it is MCP_AUTH_TOKEN, which is only for finishing a login. Apps get their own tokens. */
export const isAuthToken = (given: string): boolean => {
    const hash = (value: string): Buffer => createHash('sha256').update(value).digest();
    return timingSafeEqual(hash(given), hash(authToken()));
};

/** Finishes a login: the address to send the browser to, or null when it is unknown or expired. */
export const finishLogin = (loginId: string): string | null => {
    const login = live(logins, loginId);
    if (!login) return null;
    logins.delete(loginId);
    const code = randomUUID();
    store(codes, code, {...login, expiresAt: Date.now() + CODE_TTL_MS});
    const callback = new URL(login.redirectUri);
    callback.searchParams.set('code', code);
    if (login.state) callback.searchParams.set('state', login.state);
    return callback.toString();
};

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Where a login goes, as HTML: a website by its host, anything else by the whole address. That can
 * name a website anywhere, so nothing is cut off. Only a user name in front of the address's own
 * host goes: it could look like the host. Spaces are encoded, so an address can't pass for a text.
 */
const destinationOf = (address: string): string => {
    const url = new URL(address);
    if (['https:', 'http:'].includes(url.protocol)) {
        return `<strong>${escapeHtml(url.host)}</strong>`;
    }
    url.username = url.password = '';
    return `the app that opens <strong>${escapeHtml(url.href.replaceAll(' ', '%20'))}</strong>`;
};

const codeFor = (client: OAuthClientInformationFull, code: string): LoginRequest => {
    const entry = live(codes, code);
    if (entry?.clientId !== client.client_id) {
        throw new InvalidGrantError('Invalid or expired authorization code');
    }
    return entry;
};

/** What fails here is a temporary error: it must never look like a refused token. */
const attempt = <T>(action: () => T): T => {
    try {
        return action();
    } catch (err) {
        console.error('[arr-mcp] Request failed:', err instanceof Error ? err.message : err);
        throw new ServerError('Temporarily unavailable');
    }
};

const answer = ({access, refresh, accessExpiresAt}: Tokens): OAuthTokens => ({
    access_token: access,
    token_type: 'bearer',
    expires_in: Math.max(0, Math.floor((accessExpiresAt - Date.now()) / 1000)),
    refresh_token: refresh
});

export type AppStore = ConnectionStore<OAuthClientInformationFull>;

export const createOAuthProvider = (apps: AppStore): OAuthServerProvider => ({
    clientsStore: {
        getClient: (clientId: string) =>
            clients.get(clientId) ?? attempt(() => apps.client(clientId)),
        registerClient: (given: OAuthClientInformationFull) => {
            // These open a file or a page's own data, never an app.
            if (given.redirect_uris.some((u) => ['file:', 'blob:'].includes(new URL(u).protocol))) {
                throw new InvalidClientMetadataError('Return addresses can\'t be file: or blob:');
            }
            // Every app is a public client, whatever it asked for: no secret to store or to leak.
            const client = {...given, token_endpoint_auth_method: 'none'};
            delete client.client_secret;
            delete client.client_secret_expires_at;
            for (const id of clients.keys()) {
                if (clients.size < MAX_ENTRIES) break;
                clients.delete(id);
            }
            clients.set(client.client_id, client);
            return client;
        }
    },

    authorize: (client: OAuthClientInformationFull, params, res: Response): Promise<void> => {
        const loginId = randomUUID();
        store(logins, loginId, {
            clientId: client.client_id,
            redirectUri: params.redirectUri,
            codeChallenge: params.codeChallenge,
            state: params.state,
            expiresAt: Date.now() + LOGIN_TTL_MS
        });
        const destination = destinationOf(params.redirectUri);
        const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>arr-mcp</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:system-ui,sans-serif;background:#0f0f13;color:#e2e2e2;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px}
    .card{background:#1a1a24;border:1px solid #2a2a38;border-radius:12px;padding:32px;width:100%;max-width:360px}
    h1{font-size:18px;font-weight:600;margin-bottom:6px}
    p{font-size:13px;color:#888;margin-bottom:24px;overflow-wrap:anywhere}
    input[type=password]{width:100%;padding:10px 12px;background:#0f0f13;border:1px solid #2a2a38;border-radius:6px;color:#e2e2e2;font-size:14px;outline:none;margin-bottom:16px}
    input[type=password]:focus{border-color:#5b5bd6}
    button{width:100%;padding:10px;background:#5b5bd6;color:#fff;border:none;border-radius:6px;font-size:14px;cursor:pointer;font-weight:500}
    button:hover{background:#6e6ede}
  </style>
</head>
<body>
  <div class="card">
    <h1>arr-mcp</h1>
    <p>Enter the access token to give ${destination} control of your arr stack. Only continue if you started this yourself.</p>
    <form method="POST" action="/oauth/submit">
      <input type="hidden" name="login" value="${loginId}" />
      <input type="password" name="token" placeholder="Access token" required autofocus />
      <button type="submit">Connect</button>
    </form>
  </div>
</body>
</html>`;
        res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
        res.set('Cache-Control', 'no-store');
        res.type('html').send(html);
        return Promise.resolve();
    },

    challengeForAuthorizationCode: (client, authorizationCode): Promise<string> =>
        Promise.resolve(codeFor(client, authorizationCode).codeChallenge),

    exchangeAuthorizationCode: (
        client,
        authorizationCode,
        _codeVerifier,
        redirectUri
    ): Promise<OAuthTokens> => {
        const entry = codeFor(client, authorizationCode);
        if (redirectUri !== undefined && redirectUri !== entry.redirectUri) {
            codes.delete(authorizationCode);
            throw new InvalidGrantError('redirect_uri does not match the authorization request');
        }
        // If this can't be saved, the code stays valid, so the app can try again.
        const tokens = attempt(() => apps.connect(client, entry.redirectUri));
        codes.delete(authorizationCode);
        clients.delete(client.client_id);   // the store has it now, with its own limits
        return Promise.resolve(answer(tokens));
    },

    exchangeRefreshToken: (client, refreshToken): Promise<OAuthTokens> => {
        const tokens = attempt(() => apps.refresh(client.client_id, refreshToken));
        if (!tokens) throw new InvalidGrantError('Invalid or expired refresh token');
        return Promise.resolve(answer(tokens));
    },

    // The answer is the same for an unknown token and for one of another app.
    revokeToken: (client, {token}): Promise<void> => {
        const saved = attempt(() => apps.revoke(client.client_id, token));
        // Blocked already, but it would be back after a restart: the app should ask again.
        if (!saved) throw new ServerError('Temporarily unavailable');
        return Promise.resolve();
    },

    verifyAccessToken: (token: string): Promise<AuthInfo> => {
        const found = attempt(() => apps.verify(token));
        if (!found) throw new InvalidTokenError('Invalid or expired access token');
        return Promise.resolve({
            token,
            clientId: found.clientId,
            scopes: [],
            expiresAt: Math.ceil(found.expiresAt / 1000)
        });
    }
});
