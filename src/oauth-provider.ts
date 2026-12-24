import {createHash, randomUUID, timingSafeEqual} from 'node:crypto';

import {InvalidGrantError, InvalidTokenError} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type {OAuthServerProvider} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type {OAuthClientInformationFull, OAuthTokens} from '@modelcontextprotocol/sdk/shared/auth.js';
import type {AuthInfo} from '@modelcontextprotocol/sdk/server/auth/types.js';
import type {Response} from 'express';

/** A checked /authorize request that waits for the access token to be entered. Kept here, never sent to the browser. */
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

const clients = new Map<string, OAuthClientInformationFull>();
const logins = new Map<string, LoginRequest>();
const codes = new Map<string, LoginRequest>();

/** Adds an entry and drops expired and then the oldest ones: anyone may register and open the login page. */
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

export const isAccessToken = (given: string): boolean => {
    const hash = (value: string): Buffer => createHash('sha256').update(value).digest();
    return timingSafeEqual(hash(given), hash(authToken()));
};

/** Finishes a login: the address to send the browser to, or null when the login is unknown, expired or used. */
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

const codeFor = (client: OAuthClientInformationFull, code: string): LoginRequest => {
    const entry = live(codes, code);
    if (!entry || entry.clientId !== client.client_id) {
        throw new InvalidGrantError('Invalid or expired authorization code');
    }
    return entry;
};

export const createOAuthProvider = (): OAuthServerProvider => ({
    clientsStore: {
        getClient: (clientId: string) => clients.get(clientId),
        registerClient: (client: OAuthClientInformationFull) => {
            for (const id of clients.keys()) {
                if (clients.size < MAX_ENTRIES) break;
                clients.delete(id);
            }
            clients.set(client.client_id, client);
            return client;
        }
    },

    authorize: async (client: OAuthClientInformationFull, params, res: Response): Promise<void> => {
        const loginId = randomUUID();
        store(logins, loginId, {
            clientId: client.client_id,
            redirectUri: params.redirectUri,
            codeChallenge: params.codeChallenge,
            state: params.state,
            expiresAt: Date.now() + LOGIN_TTL_MS
        });
        const destination = escapeHtml(new URL(params.redirectUri).host);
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
    p{font-size:13px;color:#888;margin-bottom:24px}
    input[type=password]{width:100%;padding:10px 12px;background:#0f0f13;border:1px solid #2a2a38;border-radius:6px;color:#e2e2e2;font-size:14px;outline:none;margin-bottom:16px}
    input[type=password]:focus{border-color:#5b5bd6}
    button{width:100%;padding:10px;background:#5b5bd6;color:#fff;border:none;border-radius:6px;font-size:14px;cursor:pointer;font-weight:500}
    button:hover{background:#6e6ede}
  </style>
</head>
<body>
  <div class="card">
    <h1>arr-mcp</h1>
    <p>Enter the access token to give <strong>${destination}</strong> control of your arr stack. Only continue if you started this yourself.</p>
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
    },

    challengeForAuthorizationCode: async (client: OAuthClientInformationFull, authorizationCode: string): Promise<string> => {
        return codeFor(client, authorizationCode).codeChallenge;
    },

    exchangeAuthorizationCode: async (
        client: OAuthClientInformationFull,
        authorizationCode: string,
        _codeVerifier?: string,
        redirectUri?: string
    ): Promise<OAuthTokens> => {
        const entry = codeFor(client, authorizationCode);
        codes.delete(authorizationCode);
        if (redirectUri !== undefined && redirectUri !== entry.redirectUri) {
            throw new InvalidGrantError('redirect_uri does not match the authorization request');
        }
        return {access_token: authToken(), token_type: 'bearer'};
    },

    // No refresh token is ever issued, so none can be valid. Registration is open to anyone: answering here with a
    // token would hand the access token to the whole internet.
    exchangeRefreshToken: async (): Promise<OAuthTokens> => {
        throw new InvalidGrantError('Refresh tokens are not supported');
    },

    verifyAccessToken: async (token: string): Promise<AuthInfo> => {
        if (!isAccessToken(token)) {
            throw new InvalidTokenError('Invalid access token');
        }
        return {token, clientId: 'arr-mcp', scopes: []};
    }
});
