import {createHash} from 'node:crypto';

import express from 'express';
import type {ErrorRequestHandler, Express} from 'express';
import {rateLimit} from 'express-rate-limit';
import {mcpAuthRouter} from '@modelcontextprotocol/sdk/server/auth/router.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {isInitializeRequest} from '@modelcontextprotocol/sdk/types.js';
import type {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';

import {createMcpServer, TOOL_COUNT} from './server.js';
import {createOAuthProvider, finishLogin, isAccessToken} from './oauth-provider.js';

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_BODY = '1mb';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 10;

interface SessionEntry {
    server: McpServer;
    transport: StreamableHTTPServerTransport;
    tokenHash: string;
    lastAccessedAt: number;
}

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
    const sessions = new Map<string, SessionEntry>();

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

    app.all('/mcp', (req, res, next) => {
        const sessionId = req.method === 'POST' ? req.headers['mcp-session-id'] as string | undefined : undefined;
        console.error(`[arr-mcp] ${req.method} /mcp session=${sessionId ?? 'none'} auth=${req.headers.authorization ? 'yes' : 'NO'}`);

        const token = extractBearerToken(req.headers.authorization);
        if (!token || !isAccessToken(token)) {
            res.status(401).json({error: 'Unauthorized'});
            return;
        }
        res.locals.token = token;
        next();
    }, express.raw({type: () => true, limit: MAX_BODY}), async (req, res) => {
        const token = res.locals.token as string;

        if (req.method === 'POST') {
            const bodyText = Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : '';
            let parsedBody: unknown;
            try {
                parsedBody = bodyText ? JSON.parse(bodyText) : undefined;
            } catch {
                res.status(400).json({error: 'Invalid JSON'});
                return;
            }

            const sessionId = req.headers['mcp-session-id'] as string | undefined;

            if (sessionId && sessions.has(sessionId)) {
                const entry = sessions.get(sessionId)!;
                const requestTokenHash = createHash('sha256').update(token).digest('hex');
                if (requestTokenHash !== entry.tokenHash) {
                    res.status(400).json({jsonrpc: '2.0', error: {code: -32000, message: 'Bad Request: No valid session ID provided'}, id: null});
                    return;
                }
                entry.lastAccessedAt = Date.now();
                await entry.transport.handleRequest(req, res, parsedBody);
                return;
            }

            if (isInitializeRequest(parsedBody)) {
                const tokenHash = createHash('sha256').update(token).digest('hex');
                // Deterministic session ID: same token → same ID after every restart.
                // Claude.ai gets the same session ID back after re-initializing, so it
                // never notices the container restarted.
                const deterministicSessionId = tokenHash.slice(0, 36);
                const newServer = createMcpServer();
                const newTransport = new StreamableHTTPServerTransport({
                    sessionIdGenerator: (): string => deterministicSessionId,
                    onsessioninitialized: (newSessionId: string): void => {
                        sessions.set(newSessionId, {
                            server: newServer,
                            transport: newTransport,
                            tokenHash,
                            lastAccessedAt: Date.now()
                        });
                    }
                });
                newTransport.onclose = (): void => {
                    const sid = newTransport.sessionId;
                    if (sid) sessions.delete(sid);
                };
                await newServer.connect(newTransport);
                await newTransport.handleRequest(req, res, parsedBody);
                return;
            }

            if (sessionId) {
                res.status(404).json({jsonrpc: '2.0', error: {code: -32001, message: 'Session not found'}, id: null});
            } else {
                res.status(400).json({jsonrpc: '2.0', error: {code: -32000, message: 'Bad Request: No valid session ID provided'}, id: null});
            }
            return;
        }

        if (req.method === 'GET' || req.method === 'DELETE') {
            const sessionId = req.headers['mcp-session-id'] as string | undefined;
            if (!sessionId || !sessions.has(sessionId)) {
                res.status(404).json({error: 'Session not found'});
                return;
            }
            const entry = sessions.get(sessionId)!;
            const requestTokenHash = createHash('sha256').update(token).digest('hex');
            if (requestTokenHash !== entry.tokenHash) {
                res.status(400).json({error: 'Invalid or missing session ID'});
                return;
            }
            entry.lastAccessedAt = Date.now();
            await entry.transport.handleRequest(req, res);
            return;
        }

        res.status(405).json({error: 'Method Not Allowed'});
    });

    app.use(refuse);

    setInterval((): void => {
        const cutoff = Date.now() - SESSION_TTL_MS;
        for (const [sid, entry] of sessions) {
            if (entry.lastAccessedAt < cutoff) {
                sessions.delete(sid);
                entry.transport.close().catch(() => undefined);
            }
        }
    }, SESSION_TTL_MS).unref();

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
