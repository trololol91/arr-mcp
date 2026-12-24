import {vi} from 'vitest';

export interface Call {method: string; path: string; body: unknown; headers: Record<string, string>}

type Answer = unknown;

export const status = (code: number, body: string): Response => new Response(body, {status: code});

/**
 * Replaces fetch. `routes` maps "METHOD /path" to the JSON it answers (or a Response). A route
 * without a query also matches any query. Returns the calls made.
 * An unknown address fails the test.
 */
export const fakeFetch = (routes: Record<string, Answer>): Call[] => {
    const calls: Call[] = [];
    vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
        const url = new URL(input);
        const method = init.method ?? 'GET';
        const full = `${method} ${url.pathname}${url.search}`;
        const raw = init.body as string | undefined;
        let body: unknown = raw;
        try {
            body = raw === undefined ? undefined : JSON.parse(raw);
        } catch { /* a form body stays text */ }
        calls.push({
            method,
            path: url.pathname + url.search,
            body,
            headers: (init.headers ?? {}) as Record<string, string>
        });
        const key = full in routes ? full : `${method} ${url.pathname}`;
        if (!(key in routes)) return Promise.reject(new Error(`unexpected request: ${full}`));
        const answer = routes[key];
        if (answer instanceof Response) return Promise.resolve(answer.clone());
        return Promise.resolve(new Response(answer === null ? '' : JSON.stringify(answer)));
    });
    return calls;
};

/** The calls that change something. */
export const writes = (calls: Call[]): Call[] => calls.filter((c) => c.method !== 'GET');
