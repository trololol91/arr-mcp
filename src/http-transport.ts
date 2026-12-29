import {createServer} from 'node:http';
import type {Server} from 'node:http';
import {isIP} from 'node:net';

import express from 'express';
import type {ErrorRequestHandler, Express} from 'express';
import {rateLimit} from 'express-rate-limit';
import {requireBearerAuth} from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import {
    getOAuthProtectedResourceMetadataUrl, mcpAuthRouter
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import {openConnectionStore} from './connection-store.js';
import {startControl} from './control.js';
import {createMcpServer, TOOL_COUNT} from './server.js';
import {createOAuthProvider, finishLogin, isAuthToken} from './oauth-provider.js';
import type {AppStore} from './oauth-provider.js';

const MAX_BODY = '1mb';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 10;

/** Answers a request that could not be read, such as one that is too large, without internals. */
const refuse: ErrorRequestHandler = (err: {status?: number}, _req, res, next): void => {
    if (res.headersSent) {
        next(err);
        return;
    }
    const status = err.status ?? 500;
    if (status >= 500) console.error('[arr-mcp] Request failed:', err);
    res.status(status).json({error: status === 413 ? 'Request too large' : 'Request failed'});
};

export const createApp = (issuerUrl: URL, apps: AppStore): Express => {
    const oauthProvider = createOAuthProvider(apps);

    const app = express();
    // One reverse proxy in front (a tunnel or web server): its X-Forwarded-For gives the client
    // address, so the sign-in rate limits count per client and not for everyone together.
    app.set('trust proxy', 1);

    // Nobody can be recognised without the file. Not a 401: an app would throw its tokens away.
    app.use((_req, res, next) => {
        if (apps.available()) next();
        else res.status(503).json({error: 'Temporarily unavailable, see the log'});
    });

    // The address that apps connect to: a strict app refuses details that name another one.
    const resourceServerUrl = new URL('/mcp', issuerUrl);
    app.use(mcpAuthRouter({provider: oauthProvider, issuerUrl, resourceServerUrl}));

    // Only failed logins count, per client address.
    const loginLimit = rateLimit({
        windowMs: LOGIN_WINDOW_MS,
        limit: MAX_FAILED_LOGINS,
        skipSuccessfulRequests: true,
        standardHeaders: true,
        legacyHeaders: false,
        message: 'Too many failed logins. Try again in 15 minutes.'
    });

    app.post('/oauth/submit', loginLimit, express.urlencoded({extended: false}), (req, res) => {
        const {token, login} = (req.body ?? {}) as Record<string, unknown>;

        if (typeof token !== 'string' || !isAuthToken(token)) {
            res.status(401).type('html').send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>arr-mcp</title></head>
<body style="font-family:system-ui;text-align:center;padding:48px;color:#c00">
<h2>Invalid token</h2><p><a href="javascript:history.back()">Try again</a></p>
</body></html>`);
            return;
        }

        const target = typeof login === 'string' ? finishLogin(login) : null;
        if (!target) {
            res.status(400).type('text').send('This login has expired. Start again from the app you are connecting.');
            return;
        }
        res.redirect(302, target);
    });

    app.get('/health', (_req, res) => {
        res.json({status: 'ok', tools: TOOL_COUNT});
    });

    // Without sessions: each request gets its own server and transport, so an answer can only go to
    // the request that asked for it, and a restart leaves nothing behind.
    app.all('/mcp', (req, _res, next) => {
        console.error(`[arr-mcp] ${req.method} /mcp auth=${req.headers.authorization ? 'yes' : 'NO'}`);
        next();
    }, requireBearerAuth({
        verifier: oauthProvider,
        // Tells an app without a valid token where to sign in or refresh.
        resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceServerUrl)
    }), (req, res, next) => {
        if (req.method !== 'POST') {
            res.status(405).set('Allow', 'POST').json({error: 'Method Not Allowed'});
            return;
        }
        next();
    }, express.raw({type: () => true, limit: MAX_BODY}), async (req, res) => {
        let message: unknown;
        try {
            message = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : '');
        } catch {
            res.status(400).json({error: 'Invalid JSON'});
            return;
        }

        const server = createMcpServer();
        const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined});
        res.on('close', () => {
            server.close().catch(() => undefined);
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, message);
    });

    app.use(refuse);

    return app;
};

/** Unset means all interfaces, which the container needs. An empty value is refused. */
const listenAddress = (): string | undefined => {
    const host = process.env.MCP_HOST;
    if (host !== undefined && isIP(host) === 0) {
        throw new Error('MCP_HOST must be an IP address, such as 127.0.0.1, not '
            + JSON.stringify(host));
    }
    return host;
};

export const startHttpServer = async (): Promise<Server> => {
    const host = listenAddress();
    const port = parseInt(process.env.MCP_PORT ?? '3000', 10);
    const issuerUrl = new URL(process.env.ISSUER_URL ?? `http://localhost:${port}`);
    const server = createServer();

    await new Promise<void>((resolve, reject) => {
        server.once('error', (err) => {
            reject(host === undefined ? err
                : new Error(`Can't listen on MCP_HOST ${host}, port ${port}: ${err.message}`));
        }).listen({port, host}, resolve);
    });
    // Only now: opening the file takes it over, so a second start that finds the port in use must
    // not get this far. No request is read before this has finished.
    let apps: AppStore;
    try {
        apps = openConnectionStore({
            dir: process.env.DATA_DIR ?? './data',
            key: process.env.MCP_AUTH_TOKEN ?? ''
        });
        server.on('close', () => { apps.close(); });
        server.on('request', createApp(issuerUrl, apps));
    } catch (err) {
        server.close();
        throw err;
    }
    try {
        const control = await startControl(apps);
        server.on('close', () => { control.close(); });
    } catch (err) {
        console.error('[arr-mcp] The command to list and disconnect apps doesn\'t work, the rest does:',
            err instanceof Error ? err.message : err);
    }
    const where = host === undefined ? '' : `${host}, `;
    console.error(`[arr-mcp] HTTP transport listening on ${where}port ${port}`);
    return server;
};
