import {createHmac, randomBytes, randomUUID} from 'node:crypto';
import {
    closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync,
    writeFileSync
} from 'node:fs';
import {join} from 'node:path';

import {z} from 'zod';

// The connected apps and their tokens, in one file. The rules are in docs/app-tokens-design.md.
// Nothing here comes from the MCP SDK, so a new version of it doesn't touch this.

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;
const ACCESS_TTL = DAY;
const REFRESH_TTL = 90 * DAY;
/** How long a refresh token still works after the pair that replaced it was first used. */
const GRACE = 60 * SECOND;
const CHECK_EVERY = 10 * SECOND;
const LAST_USED_EVERY = HOUR;
const KEEP_CLIENT = 90 * DAY;
const MAX_ENDED_CLIENTS = 100;
/** A connection ends beyond this, so it can't fill the disk. Normal use needs about 90. */
const MAX_PAIRS = 1000;
const FILE = 'connections.json';

const pairSchema = z.object({
    access: z.string(),
    accessExpiresAt: z.number(),
    refresh: z.string(),
    refreshExpiresAt: z.number(),
    firstUsedAt: z.number().optional()
});
const connectionSchema = z.object({
    id: z.string(),
    clientId: z.string(),
    redirectUri: z.string(),
    signedInAt: z.number(),
    lastUsedAt: z.number(),
    /** Oldest first; each one replaced the one before it. The last is the current one. */
    pairs: z.array(pairSchema).min(1)
});
const clientSchema = z.object({
    registration: z.looseObject({client_id: z.string(), client_name: z.string().optional()}),
    /** When its connection ended; not set while it is connected. */
    endedAt: z.number().optional()
});
const stateSchema = z.object({
    version: z.literal(1),
    /** The server that started last. */
    owner: z.string(),
    connections: z.array(connectionSchema),
    clients: z.array(clientSchema)
});

type Pair = z.infer<typeof pairSchema>;
type Connection = z.infer<typeof connectionSchema>;
type Client = z.infer<typeof clientSchema>;
type State = z.infer<typeof stateSchema>;

/** What an app registered. Kept as it is. */
export interface Registration {client_id: string; client_name?: string | undefined}

export interface Tokens {access: string; refresh: string; accessExpiresAt: number}

export interface Verified {connectionId: string; clientId: string; expiresAt: number}

export interface ConnectedApp {
    id: string;
    /** Chosen by the app: don't trust it. */
    name: string;
    redirectUri: string;
    signedInAt: number;
    lastUsedAt: number;
}

/** The file can't be read or written now: a temporary error, which says nothing about a token. */
export class StoreUnavailableError extends Error {}

export interface ConnectionStore<R extends Registration> {
    /** Finishes a sign-in. Replaces an earlier connection of the same app. */
    connect: (registration: R, redirectUri: string) => Tokens;
    /** The registration of an app that is connected, or was until recently. */
    client: (clientId: string) => R | undefined;
    /** Whom an access token belongs to; undefined when it is unknown or expired. */
    verify: (access: string) => Verified | undefined;
    /** The next pair of tokens; undefined when the refresh token isn't valid. */
    refresh: (clientId: string, refresh: string) => Tokens | undefined;
    /** Ends the connection of the app's own token. `false`: an ended one isn't saved yet. */
    revoke: (clientId: string, token: string) => boolean;
    list: () => ConnectedApp[];
    /** `saved: false`: the app is blocked, but would be back after a restart. */
    disconnect: (id: string) => {found: boolean; saved: boolean};
    disconnectAll: () => {count: number; saved: boolean};
    /** Whether the file can be used now. */
    available: () => boolean;
    close: () => void;
}

interface Options {
    dir: string;
    /** MCP_AUTH_TOKEN: with another one, no stored token matches any more. */
    key: string;
    log?: (message: string) => void;
}

const reason = (err: unknown): string => err instanceof Error ? err.message : String(err);

const newPair = (hash: (token: string) => string): {pair: Pair; tokens: Tokens} => {
    const access = randomBytes(32).toString('base64url');
    const refresh = randomBytes(32).toString('base64url');
    const accessExpiresAt = Date.now() + ACCESS_TTL;
    return {
        pair: {
            access: hash(access),
            accessExpiresAt,
            refresh: hash(refresh),
            refreshExpiresAt: Date.now() + REFRESH_TTL
        },
        tokens: {access, refresh, accessExpiresAt}
    };
};

const isLive = (connection: Connection): boolean =>
    connection.pairs.some((p) => p.refreshExpiresAt > Date.now());

/** Drops what has expired: old pairs, connections without a valid pair, and old registrations. */
const tidy = (state: State): void => {
    const now = Date.now();
    state.connections = state.connections.filter(isLive);
    for (const connection of state.connections) {
        connection.pairs = connection.pairs.filter((p) => p.refreshExpiresAt > now);
    }

    const connected = new Set(state.connections.map((c) => c.clientId));
    for (const client of state.clients) {
        if (connected.has(client.registration.client_id)) delete client.endedAt;
        else client.endedAt ??= now;
    }
    const ended = state.clients
        .filter((c) => c.endedAt !== undefined && c.endedAt > now - KEEP_CLIENT)
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
        .slice(0, MAX_ENDED_CLIENTS);
    state.clients = state.clients.filter((c) => c.endedAt === undefined || ended.includes(c));
};

/** Opens the file, or makes it. Throws when it is damaged or the folder can't be used. */
export const openConnectionStore = <R extends Registration>(
    {dir, key, log = console.error}: Options
): ConnectionStore<R> => {
    const file = join(dir, FILE);
    const owner = randomUUID();
    const temporary = `${file}.${owner}.tmp`;
    const hash = (token: string): string => createHmac('sha256', key).update(token).digest('hex');

    let state: State;
    /** `taken`: another server uses the file; only a restart of this one changes that. */
    let status: 'ok' | 'unreadable' | 'taken' = 'ok';
    /** An ended connection is not in the file yet. */
    let unsaved = false;
    /** New pairs by the hash of the refresh token they replaced, to give the same pair again. */
    const repeatable = new Map<string, Tokens>();

    let folderSyncFailed = false;

    const read = (): State => stateSchema.parse(JSON.parse(readFileSync(file, 'utf-8')));

    /** Without this, the old file could be back after a power cut. */
    const syncFolder = (): void => {
        try {
            const fd = openSync(dir, 'r');
            try {
                fsyncSync(fd);
            } finally {
                closeSync(fd);
            }
        } catch (err) {
            // No failed save: the new file is in place already. Some disks never allow this.
            if (!folderSyncFailed) {
                log(`[arr-mcp] Can't flush ${dir} to disk. A power cut could undo the last `
                    + `changes: ${reason(err)}`);
            }
            folderSyncFailed = true;
        }
    };

    const write = (next: State): void => {
        try {
            const fd = openSync(temporary, 'w', 0o600);
            try {
                writeFileSync(fd, JSON.stringify(next, null, 2));
                fsyncSync(fd);
            } finally {
                closeSync(fd);
            }
            renameSync(temporary, file);
        } catch (err) {
            rmSync(temporary, {force: true});
            throw err;
        }
        syncFolder();
    };

    /** Looks whether the file is there and still belongs to this server. */
    const check = (): void => {
        if (status === 'taken') return;
        try {
            if (read().owner !== owner) {
                status = 'taken';
                log(`[arr-mcp] Another server uses ${file}. This one refuses every request now: `
                    + 'stop the other server, then restart this one.');
                return;
            }
            if (status === 'unreadable') log(`[arr-mcp] ${file} can be read again.`);
            status = 'ok';
        } catch (err) {
            if (status === 'ok') {
                log(`[arr-mcp] Can't read ${file}, refusing requests until it is back: ${reason(err)}`);
            }
            status = 'unreadable';
        }
    };

    const requireFile = (): void => {
        if (status !== 'ok') throw new StoreUnavailableError(`${FILE} can't be used now`);
    };

    // Check and write are synchronous: nothing else in this process runs between them.
    const save = (next: State): void => {
        check();
        requireFile();
        try {
            write(next);
        } catch (err) {
            throw new StoreUnavailableError(`Can't save ${FILE}: ${reason(err)}`);
        }
        if (unsaved) log('[arr-mcp] The disconnected app is saved now.');
        unsaved = false;
    };

    /** Makes a change, and keeps it only if it could be saved. */
    const update = <T>(change: (next: State) => T): T => {
        const next = structuredClone(state);
        const result = change(next);
        tidy(next);
        save(next);
        state = next;
        return result;
    };

    /** Blocks at once, also when that can't be saved: then it is tried again until it works. */
    const end = (ids: string[]): boolean => {
        const next = structuredClone(state);
        next.connections = next.connections.filter((c) => !ids.includes(c.id));
        tidy(next);
        state = next;
        try {
            save(next);
            return true;
        } catch (err) {
            unsaved = true;
            log(`[arr-mcp] An app is disconnected, but that isn't saved yet; trying again: ${reason(err)}`);
            return false;
        }
    };

    /** For the command: with the file as it is now, and never on behalf of another server. */
    const requireOwnFile = (): void => {
        check();
        // Another server decides who is connected: blocking here would mean nothing.
        if (status === 'taken') requireFile();
    };

    const registrationOf = (clientId: string): Registration | undefined =>
        state.clients.find((c) => c.registration.client_id === clientId)?.registration;

    const locate = (
        match: (pair: Pair) => boolean
    ): {connection: Connection; index: number; pair: Pair} | undefined => {
        for (const connection of state.connections) {
            const index = connection.pairs.findIndex(match);
            const pair = connection.pairs[index];
            if (pair) return {connection, index, pair};
        }
        return undefined;
    };

    /** The same connection in the copy that `update` works on. */
    const inCopy = (next: State, id: string): Connection => {
        const connection = next.connections.find((c) => c.id === id);
        if (!connection) throw new Error('unknown connection');
        return connection;
    };

    const tick = (): void => {
        check();
        if (status !== 'ok') return;
        if (unsaved) {
            try {
                save(state);
            } catch { /* logged when it failed first; the next round tries again */ }
        }
        // Tokens stay in memory only as long as they may be asked for again.
        for (const old of repeatable.keys()) {
            const found = locate((p) => p.refresh === old);
            const usedAt = found?.connection.pairs[found.index + 1]?.firstUsedAt;
            if (!found || (usedAt !== undefined && Date.now() > usedAt + GRACE)) {
                repeatable.delete(old);
            }
        }
    };

    const cantWrite = (err: unknown): Error =>
        new Error(`Can't write to ${dir}: the folder must belong to the user that runs the server. `
            + reason(err), {cause: err});

    try {
        mkdirSync(dir, {recursive: true, mode: 0o700});
    } catch (err) {
        throw cantWrite(err);
    }
    try {
        state = {...read(), owner};
    } catch (err) {
        const {code} = err as NodeJS.ErrnoException;
        // The folder or the file belongs to someone else: that doesn't make it damaged.
        if (code === 'EACCES' || code === 'EPERM') throw cantWrite(err);
        if (code !== 'ENOENT') {
            throw new Error(`${file} is damaged or can't be read. Restore a copy, or delete it: `
                + `then every app has to sign in again. ${reason(err)}`, {cause: err});
        }
        state = {version: 1, owner, connections: [], clients: []};
    }
    tidy(state);
    try {
        for (const name of readdirSync(dir)) {
            if (name.startsWith(`${FILE}.`) && name.endsWith('.tmp')) rmSync(join(dir, name), {force: true});
        }
        write(state);
    } catch (err) {
        throw cantWrite(err);
    }
    const timer = setInterval(tick, CHECK_EVERY).unref();

    return {
        connect: (registration, redirectUri) => {
            requireFile();
            const {pair, tokens} = newPair(hash);
            update((next) => {
                const clientId = registration.client_id;
                next.connections = next.connections.filter((c) => c.clientId !== clientId);
                next.clients = next.clients.filter((c) => c.registration.client_id !== clientId);
                next.clients.push({registration: {...registration} as Client['registration']});
                next.connections.push({
                    id: randomBytes(4).toString('hex'),
                    clientId,
                    redirectUri,
                    signedInAt: Date.now(),
                    lastUsedAt: Date.now(),
                    pairs: [pair]
                });
            });
            return tokens;
        },

        client: (clientId) => {
            requireFile();
            return registrationOf(clientId) as R | undefined;
        },

        verify: (access) => {
            requireFile();
            const wanted = hash(access);
            const found = locate((p) => p.access === wanted);
            if (!found || found.pair.accessExpiresAt <= Date.now()) return undefined;
            const {connection, index, pair} = found;
            const now = Date.now();
            if (pair.firstUsedAt === undefined) {
                // Before the answer: the rules for the previous refresh token depend on it.
                update((next) => {
                    const copy = inCopy(next, connection.id);
                    copy.lastUsedAt = now;
                    const used = copy.pairs[index];
                    if (used) used.firstUsedAt = now;
                });
            } else if (now - connection.lastUsedAt >= LAST_USED_EVERY) {
                connection.lastUsedAt = now;
                try {
                    save(state);
                } catch (err) {
                    log(`[arr-mcp] Can't save when an app was last used: ${reason(err)}`);
                    requireFile();
                }
            }
            return {
                connectionId: connection.id,
                clientId: connection.clientId,
                expiresAt: pair.accessExpiresAt
            };
        },

        refresh: (clientId, refresh) => {
            // Now, not up to 10 seconds ago: another server may know this token.
            check();
            requireFile();
            const now = Date.now();
            const old = hash(refresh);
            const found = locate((p) => p.refresh === old);
            if (found?.connection.clientId !== clientId) return undefined;
            if (found.pair.refreshExpiresAt <= now) return undefined;
            const {connection, index} = found;
            const successor = connection.pairs[index + 1];

            if (successor?.firstUsedAt !== undefined && now > successor.firstUsedAt + GRACE) {
                log(`[arr-mcp] An old refresh token of connection ${connection.id} was used again. `
                    + 'It may be stolen: the app is disconnected.');
                end([connection.id]);
                return undefined;
            }
            const again = successor && repeatable.get(old);
            if (again && (successor.firstUsedAt !== undefined || again.accessExpiresAt > now)) {
                return again;
            }
            // Used, but this server can't repeat it after a restart. The app has the pair already.
            if (successor?.firstUsedAt !== undefined) return undefined;

            // Forgetting old pairs instead would let a thief hide the token that was stolen.
            const kept = connection.pairs.slice(0, index + 1)
                .filter((p) => p.refreshExpiresAt > now);
            if (kept.length >= MAX_PAIRS) {
                log(`[arr-mcp] Connection ${connection.id} was refreshed too often `
                    + `(${MAX_PAIRS} pairs of tokens): the app is disconnected.`);
                end([connection.id]);
                return undefined;
            }

            const {pair, tokens} = newPair(hash);
            update((next) => {
                const copy = inCopy(next, connection.id);
                copy.lastUsedAt = now;
                // A successor that nobody used is replaced, so there is only ever one chain.
                const used = copy.pairs[index];
                if (used) used.firstUsedAt ??= now;
                copy.pairs = [...copy.pairs.slice(0, index + 1), pair];
            });
            repeatable.set(old, tokens);
            return tokens;
        },

        revoke: (clientId, token) => {
            check();
            requireFile();
            const wanted = hash(token);
            const found = locate((p) => p.access === wanted || p.refresh === wanted);
            // Asked again after a failed save, the token is gone here but not in the file.
            if (found?.connection.clientId !== clientId) return !unsaved;
            return end([found.connection.id]);
        },

        list: () => {
            check();
            requireFile();
            return state.connections.filter(isLive).map((c) => ({
                id: c.id,
                name: registrationOf(c.clientId)?.client_name ?? '',
                redirectUri: c.redirectUri,
                signedInAt: c.signedInAt,
                lastUsedAt: c.lastUsedAt
            }));
        },

        disconnect: (id) => {
            requireOwnFile();
            if (!state.connections.some((c) => c.id === id)) {
                return {found: false, saved: !unsaved};
            }
            return {found: true, saved: end([id])};
        },

        disconnectAll: () => {
            requireOwnFile();
            const ids = state.connections.map((c) => c.id);
            return {count: ids.length, saved: ids.length > 0 ? end(ids) : !unsaved};
        },

        available: () => status === 'ok',

        close: () => { clearInterval(timer); }
    };
};
