import express from 'express';
import type {ErrorRequestHandler, Express} from 'express';
import {rateLimit} from 'express-rate-limit';
import {mcpAuthRouter} from '@modelcontextprotocol/sdk/server/auth/router.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import {createMcpServer, TOOL_COUNT} from './server.js';
import {createOAuthProvider, finishLogin, isAccessToken} from './oauth-provider.js';

const MAX_BODY = '1mb';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 10;

const extractBearerToken = (authHeader: string | undefined): string | null => {
    if (!authHeader?.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    return token || null;
};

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

export const createApp = (issuerUrl: URL): Express => {
    const oauthProvider = createOAuthProvider();

    const app = express();
    // One reverse proxy in front (a tunnel or web server): its X-Forwarded-For gives the client
    // address, so the sign-in rate limits count per client and not for everyone together.
    app.set('trust proxy', 1);

    app.use(mcpAuthRouter({provider: oauthProvider, issuerUrl}));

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

        if (typeof token !== 'string' || !isAccessToken(token)) {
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
    app.all('/mcp', (req, res, next) => {
        console.error(`[arr-mcp] ${req.method} /mcp auth=${req.headers.authorization ? 'yes' : 'NO'}`);

        const token = extractBearerToken(req.headers.authorization);
        if (!token || !isAccessToken(token)) {
            res.status(401).json({error: 'Unauthorized'});
            return;
        }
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

export const startHttpServer = async (): Promise<void> => {
    const port = parseInt(process.env.MCP_PORT ?? '3000', 10);
    const app = createApp(new URL(process.env.ISSUER_URL ?? `http://localhost:${port}`));

    await new Promise<void>((resolve, reject) => {
        app.listen(port, () => {
            console.error(`[arr-mcp] HTTP transport listening on port ${port}`);
            resolve();
        }).on('error', reject);
    });
};
