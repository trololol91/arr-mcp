import {beforeEach, vi} from 'vitest';

beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    const env = {
        MCP_AUTH_TOKEN: 'made-up-token',
        SONARR_URL: 'http://sonarr.test',
        SONARR_API_KEY: 'sonarr-key',
        RADARR_URL: 'http://radarr.test',
        RADARR_API_KEY: 'radarr-key',
        SEERR_URL: 'http://seerr.test',
        SEERR_API_KEY: 'seerr-key',
        QBT_URL: 'http://qbt.test',
        TMDB_URL: 'http://tmdb.test/3',
        TMDB_API_KEY: 'tmdb-key',
        ANILIST_URL: 'http://anilist.test/'
    };
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
});
