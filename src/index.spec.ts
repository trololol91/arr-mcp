import type {Server} from 'node:http';

import {afterEach, beforeEach, expect, it, vi} from 'vitest';

import {startHttpServer} from './http-transport.js';

vi.mock('./http-transport.js', () => ({startHttpServer: vi.fn()}));

const said = (): string => vi.mocked(console.error).mock.calls.join('\n');

beforeEach(() => {
    vi.resetModules();   // the start runs when the file is loaded
    vi.mocked(startHttpServer).mockReset().mockResolvedValue({} as Server);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

it('starts with all required settings', async () => {
    await import('./index.js');
    expect(startHttpServer).toHaveBeenCalledOnce();
});

it.each([
    [['MCP_AUTH_TOKEN']], [['SONARR_API_KEY']], [['RADARR_API_KEY']], [['TMDB_API_KEY']],
    [['MCP_AUTH_TOKEN', 'TMDB_API_KEY']]
])('does not start without %j, and names what is missing', async (names) => {
    vi.spyOn(process, 'exit').mockImplementation((code) => { throw new Error(`exit ${code}`); });
    for (const name of names) vi.stubEnv(name, '');
    await expect(import('./index.js')).rejects.toThrow('exit 1');
    expect(said()).toBe(`[arr-mcp] Missing required env vars: ${names.join(', ')}`);
    expect(startHttpServer).not.toHaveBeenCalled();
});

it('ends with an error when the server can\'t start', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.mocked(startHttpServer).mockRejectedValueOnce(new Error('made-up error'));
    await import('./index.js');
    await vi.waitFor(() => { expect(exit).toHaveBeenCalledWith(1); });
    expect(said()).toContain('made-up error');
});
