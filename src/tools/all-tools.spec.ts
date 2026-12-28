import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {beforeAll, describe, expect, it, vi} from 'vitest';

import {createMcpServer} from '../server.js';
import {fakeFetch, status, writes} from '../testing/fetch.js';
import type {Call} from '../testing/fetch.js';

// The UI pages are build output, and the port file belongs to gluetun: both are made up.
vi.mock('node:fs', () => ({readFileSync: () => 'page'}));
vi.mock('node:fs/promises', () => ({readFile: () => Promise.resolve('51820\n')}));

const queue = 'removeFromClient=true&blocklist=false&skipRedownload=false';
const block = {enabled: true, required: [], ignored: ['BAD'], indexerId: 0, tags: []};
const port = 'json=%7B%22listen_port%22%3A51820%2C%22random_port%22%3Afalse%2C%22upnp%22%3Afalse%7D';
const torrent = '0123456789abcdef0123456789abcdef01234567';

type Args = Record<string, unknown>;

// Tools that make exactly one request: which one, and with what body.
const single: [string, Args, string, unknown?][] = [
    ['sonarr_find_series', {term: 'a & b'}, 'GET /api/v3/series/lookup?term=a%20%26%20b'],
    ['sonarr_get_episode_history', {episodeId: 1}, 'GET /api/v3/history?episodeId=1&pageSize=20'],
    ['sonarr_delete_episode_file', {episodeFileId: 1}, 'DELETE /api/v3/episodefile/1'],
    ['sonarr_search_episode', {episodeId: 1}, 'POST /api/v3/command', {name: 'EpisodeSearch', episodeIds: [1]}],
    ['sonarr_blocklist_release', {historyId: 1}, 'POST /api/v3/history/failed/1', {}],
    ['sonarr_list', {type: 'release_profiles'}, 'GET /api/v3/releaseprofile'],
    ['sonarr_add_release_profile', {ignored: 'BAD'}, 'POST /api/v3/releaseprofile', block],
    ['sonarr_delete_release_profile', {profileId: 1}, 'DELETE /api/v3/releaseprofile/1'],
    ['sonarr_list', {type: 'queue'}, 'GET /api/v3/queue?pageSize=50'],
    ['sonarr_list', {type: 'missing'}, 'GET /api/v3/wanted/missing?pageSize=20&sortKey=airDateUtc&sortDir=desc'],
    ['sonarr_list', {type: 'health'}, 'GET /api/v3/health'],
    ['sonarr_list', {type: 'disk_space'}, 'GET /api/v3/diskspace'],
    ['sonarr_refresh_series', {}, 'POST /api/v3/command', {name: 'RefreshSeries'}],
    ['sonarr_refresh_series', {seriesId: 3}, 'POST /api/v3/command', {name: 'RefreshSeries', seriesId: 3}],
    ['sonarr_get_series', {seriesId: 3}, 'GET /api/v3/series/3'],
    ['sonarr_list', {type: 'tags'}, 'GET /api/v3/tag'],
    ['sonarr_remove_from_queue', {queueId: 1}, `DELETE /api/v3/queue/1?${queue}`],
    ['sonarr_grab_release', {guid: 'g', indexerId: 2}, 'POST /api/v3/release', {guid: 'g', indexerId: 2}],
    ['radarr_find_movie', {term: 'x y'}, 'GET /api/v3/movie/lookup?term=x%20y'],
    ['radarr_get_movie_history', {movieId: 1}, 'GET /api/v3/history?movieId=1&pageSize=20'],
    ['radarr_delete_movie_file', {movieFileId: 1}, 'DELETE /api/v3/moviefile/1'],
    ['radarr_search_movie', {movieId: 1}, 'POST /api/v3/command', {name: 'MoviesSearch', movieIds: [1]}],
    ['radarr_blocklist_release', {historyId: 1}, 'POST /api/v3/history/failed/1', {}],
    ['radarr_list', {type: 'release_profiles'}, 'GET /api/v3/releaseprofile'],
    ['radarr_add_release_profile', {ignored: 'BAD'}, 'POST /api/v3/releaseprofile', block],
    ['radarr_delete_release_profile', {profileId: 1}, 'DELETE /api/v3/releaseprofile/1'],
    ['radarr_list', {type: 'queue'}, 'GET /api/v3/queue?pageSize=50'],
    ['radarr_list', {type: 'missing', pageSize: 5}, 'GET /api/v3/wanted/missing?pageSize=5&sortKey=inCinemas&sortDir=desc'],
    ['radarr_list', {type: 'health'}, 'GET /api/v3/health'],
    ['radarr_list', {type: 'disk_space'}, 'GET /api/v3/diskspace'],
    ['radarr_get_movie', {movieId: 1}, 'GET /api/v3/movie/1'],
    ['radarr_list', {type: 'tags'}, 'GET /api/v3/tag'],
    ['radarr_remove_movie', {movieId: 1}, 'DELETE /api/v3/movie/1?deleteFiles=true&addImportExclusion=false'],
    ['radarr_remove_movie', {movieId: 1, deleteFiles: false}, 'DELETE /api/v3/movie/1?deleteFiles=false&addImportExclusion=false'],
    ['radarr_remove_from_queue', {queueId: 1}, `DELETE /api/v3/queue/1?${queue}`],
    ['radarr_grab_release', {guid: 'g', indexerId: 2}, 'POST /api/v3/release', {guid: 'g', indexerId: 2}],
    ['seerr_search', {query: 'a&b'}, 'GET /api/v1/search?query=a%26b&page=1'],
    ['seerr_get_requests', {}, 'GET /api/v1/request?take=20&skip=0&filter=all&sort=added'],
    ['seerr_approve_request', {requestId: 1}, 'POST /api/v1/request/1/approve', {}],
    ['seerr_decline_request', {requestId: 1}, 'POST /api/v1/request/1/decline', {}],
    ['seerr_recommendations', {tmdbId: 5, mediaType: 'movie'}, 'GET /api/v1/movie/5/recommendations?page=1'],
    ['seerr_recommendations', {tmdbId: 5, mediaType: 'tv', page: 2}, 'GET /api/v1/tv/5/recommendations?page=2'],
    ['seerr_request', {tmdbId: 5, mediaType: 'movie'}, 'POST /api/v1/request', {mediaType: 'movie', mediaId: 5}],
    ['qbt_list_torrents', {}, 'GET /api/v2/torrents/info?filter=all'],
    ['qbt_delete_torrent', {hash: torrent}, 'POST /api/v2/torrents/delete', `hashes=${torrent}&deleteFiles=false`],
    ['qbt_delete_torrent', {hash: torrent, deleteFiles: true}, 'POST /api/v2/torrents/delete', `hashes=${torrent}&deleteFiles=true`],
    ['qbt_add_torrent', {url: 'magnet:?x'}, 'POST /api/v2/torrents/add', 'urls=magnet%3A%3Fx'],
    ['qbt_add_torrent', {url: 'u', savePath: '/d', category: 'c', paused: true}, 'POST /api/v2/torrents/add', 'urls=u&savepath=%2Fd&category=c&paused=true&stopped=true'],
    ['qbt_sync_vpn_port', {}, 'POST /api/v2/app/setPreferences', port]
];

const arr = {
    'GET /api/v3/qualityprofile': [{id: 4}],
    'GET /api/v3/rootfolder': [{path: '/media'}],
    'GET /api/v3/tag': [{id: 1, label: 'local'}]
};
const page = {page: 1, totalPages: 1, total_pages: 1, results: []};
const seerr = (path: string): Args => ({
    [`GET /api/v1${path}`]: page,
    'GET /api/v1/settings/main': {},
    'GET /api/v1/blocklist': {results: []}
});
const show = {
    'GET /api/v1/tv/5': {externalIds: {tvdbId: 6}},
    'POST /api/v1/request': {id: 1}
};
const tmdb = (path: string): Args => ({[`GET /3${path}`]: page, 'GET /api/v1/media': {}});
const anime = {'POST /': {data: {Page: {pageInfo: {hasNextPage: false}, media: []}}}};

// The other tools: every request they make, with its answer. A request without its query here has
// it checked next to the service, like what the tool does with the answers.
const others: [string, Args, Args][] = [
    ['sonarr_get_episode', {seriesId: 9, season: 1, episode: 2}, {'GET /api/v3/episode?seriesId=9&seasonNumber=1': [{episodeNumber: 2}]}],
    ['sonarr_list', {type: 'calendar'}, {'GET /api/v3/calendar': []}],
    ['sonarr_add_series', {tvdbId: 3, title: 'T', tags: ['local']}, {...arr, 'POST /api/v3/series': {}}],
    ['sonarr_update_series', {seriesId: 9}, {'GET /api/v3/series/9': {}, 'PUT /api/v3/series/9': {}}],
    ['sonarr_remove_series', {seriesId: 9, removeSeries: true}, {'DELETE /api/v3/series/9?deleteFiles=false&addImportListExclusion=false': null}],
    ['sonarr_remove_series', {seriesId: 9, removeSeries: true, deleteFiles: true}, {'DELETE /api/v3/series/9?deleteFiles=true&addImportListExclusion=false': null}],
    ['sonarr_remove_series', {seriesId: 9, monitor: 'none'}, {'GET /api/v3/series/9': {}, 'PUT /api/v3/series/9': {}}],
    ['sonarr_remove_series', {seriesId: 9, seasonNumber: 2}, {'GET /api/v3/episodefile?seriesId=9': [{id: 5, seasonNumber: 2}], 'DELETE /api/v3/episodefile/bulk': null}],
    ['sonarr_interactive_search', {episodeId: 1}, {'GET /api/v3/release?episodeId=1': []}],
    ['sonarr_interactive_search_ui', {episodeId: 1}, {'GET /api/v3/release?episodeId=1': []}],
    ['radarr_list', {type: 'calendar'}, {'GET /api/v3/calendar': []}],
    ['radarr_add_movie', {tmdbId: 3, title: 'M', tags: ['local']}, {...arr, 'POST /api/v3/movie': {}}],
    ['radarr_update_movie', {movieId: 9}, {'GET /api/v3/movie/9': {}, 'PUT /api/v3/movie/9': {}}],
    ['radarr_interactive_search', {movieId: 1}, {'GET /api/v3/release?movieId=1': []}],
    ['radarr_interactive_search_ui', {movieId: 1}, {'GET /api/v3/release?movieId=1': []}],
    ['seerr_discover', {type: 'trending'}, seerr('/discover/trending')],
    ['seerr_discover', {type: 'popular_movies'}, seerr('/discover/movies')],
    ['seerr_discover', {type: 'upcoming'}, seerr('/discover/movies/upcoming')],
    ['seerr_discover', {type: 'popular_tv'}, seerr('/discover/tv')],
    ['seerr_get_overview', {tmdbId: 5, mediaType: 'movie'}, {'GET /api/v1/movie/5': {}}],
    ['seerr_get_ratings', {tmdbId: 5, mediaType: 'tv'}, {'GET /api/v1/tv/5/ratings': {}}],
    ['seerr_request', {tmdbId: 5, mediaType: 'tv'}, show],
    ['seerr_request', {tmdbId: 5, mediaType: 'tv', seasons: [2]}, show],
    ['seerr_request_by_title', {title: 'T'}, {'GET /api/v1/search': {results: [{id: 5, mediaType: 'tv'}]}, ...show}],
    ['qbt_list_torrents', {filter: 'paused'}, {'GET /api/v2/app/version': status(200, 'v5.1.0'), 'GET /api/v2/torrents/info?filter=stopped': []}],
    ['anilist_discover', {type: 'trending'}, anime],
    ['anilist_discover', {type: 'popular'}, anime],
    ['anilist_discover', {type: 'seasonal'}, anime],
    ['anilist_search', {query: 'x'}, anime],
    ['anilist_ui_page', {type: 'trending', page: 1}, anime],
    ['anilist_get_description', {id: 1}, {'POST /': {data: {Media: {}}}}],
    ['anilist_discover_ui', {type: 'trending'}, anime],
    ['anilist_discover_ui', {type: 'popular'}, anime],
    ['anilist_discover_ui', {type: 'seasonal'}, anime],
    ['anilist_discover_ui', {type: 'search', query: 'x'}, anime],
    ['tmdb_discover_movie', {}, {'GET /3/discover/movie': page}],
    ['tmdb_discover_tv', {}, {'GET /3/discover/tv': page}],
    ['tmdb_discover_page', {type: 'trending', page: 1}, tmdb('/trending/all/week')],
    ['tmdb_discover_ui', {type: 'trending'}, tmdb('/trending/all/week')],
    ['tmdb_discover_ui', {type: 'trending_day'}, tmdb('/trending/all/day')],
    ['tmdb_discover_ui', {type: 'trending_movies'}, tmdb('/trending/movie/week')],
    ['tmdb_discover_ui', {type: 'trending_movies_day'}, tmdb('/trending/movie/day')],
    ['tmdb_discover_ui', {type: 'trending_tv'}, tmdb('/trending/tv/week')],
    ['tmdb_discover_ui', {type: 'trending_tv_day'}, tmdb('/trending/tv/day')],
    ['tmdb_discover_ui', {type: 'popular_movies'}, tmdb('/discover/movie')],
    ['tmdb_discover_ui', {type: 'popular_tv'}, tmdb('/discover/tv')],
    ['tmdb_discover_ui', {type: 'upcoming'}, tmdb('/discover/movie')],
    ['tmdb_discover_ui', {type: 'airing_tv'}, tmdb('/discover/tv')],
    ['tmdb_discover_ui', {type: 'top_rated_movies'}, tmdb('/movie/top_rated')],
    ['tmdb_discover_ui', {type: 'top_rated_tv'}, tmdb('/tv/top_rated')]
];

/** Valid arguments for every tool, and whether it asks for something before it changes anything. */
const all: [string, Args, boolean][] = [
    ...single.map(([name, args, request]): [string, Args, boolean] => [name, args, request.startsWith('GET')]),
    ...others.map(([name, args, routes]): [string, Args, boolean] =>
        [name, args, Object.keys(routes).some((r) => r.startsWith('GET'))])
];

const services: Record<string, string> = {
    sonarr: 'Sonarr', radarr: 'Radarr', qbt: 'qBittorrent', seerr: 'Seerr', tmdb: 'TMDB', anilist: 'AniList'
};

interface Schema {
    properties?: Record<string, {type?: string}>;
    required?: string[];
    additionalProperties?: unknown;
}
const schemas = new Map<string, Schema>();
let client: Client;

beforeAll(async () => {
    client = new Client({name: 'test', version: '0'});
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer().connect(a), client.connect(b)]);
    for (const tool of (await client.listTools()).tools) {
        schemas.set(tool.name, tool.inputSchema);
    }
});

const call = async (name: string, args: Args): Promise<{text: string; isError: boolean}> => {
    const result = await client.callTool({name, arguments: args});
    const [first] = result.content as {text: string}[];
    return {text: first?.text ?? '', isError: result.isError === true};
};

const asked = (calls: Call[]): string[] => calls.map((c) => `${c.method} ${c.path}`);

it('has a row for every tool that the server offers', () => {
    expect([...new Set(all.map(([name]) => name))].sort()).toEqual([...schemas.keys()].sort());
});

describe('valid arguments', () => {
    it.each(single)('%s %j', async (name, args, request, body) => {
        const calls = fakeFetch({[request]: {ok: true}});
        const {text, isError} = await call(name, args);
        // The request first: a wrong one also fails the call, as if the service were down.
        expect(asked(calls)).toEqual([request]);
        expect(isError, text).toBe(false);
        expect(JSON.parse(text)).toEqual(name === 'qbt_sync_vpn_port' ? {updated: true, listen_port: 51820} : {ok: true});
        expect(calls[0]?.body).toEqual(body);
    });

    it.each(others)('%s %j', async (name, args, routes) => {
        const calls = fakeFetch(routes);
        const {text, isError} = await call(name, args);
        expect(asked(calls).map((c) => c in routes ? c : c.split('?')[0]).sort()).toEqual(Object.keys(routes).sort());
        expect(isError, text).toBe(false);
    });
});

it.each(all)('%s %j refuses wrong and missing arguments before any request', async (name, args) => {
    const calls = fakeFetch({});
    const {properties = {}, required = []} = schemas.get(name) ?? {};
    const wrong: [string, Args][] = Object.entries(properties).flatMap(([key, {type}]) => {
        const values = type === 'array' ? ['x', [{}]] : [type === 'string' ? 5 : 'x'];
        return values.map((value): [string, Args] => [key, {...args, [key]: value}]);
    });
    for (const key of required) {
        wrong.push([key, Object.fromEntries(Object.entries(args).filter(([k]) => k !== key))]);
    }
    for (const [key, given] of wrong) {
        const {text, isError} = await call(name, given);
        expect(isError, `${key} in ${JSON.stringify(given)}`).toBe(true);
        expect(text).toContain(key);
    }
    expect(calls).toEqual([]);
});

it.each(all)('%s %j refuses an argument that it does not have', async (name, args) => {
    const calls = fakeFetch({});
    const {text, isError} = await call(name, {...args, misspelled: false});
    expect(isError).toBe(true);
    expect(text).toContain('"misspelled"');
    expect(calls).toEqual([]);
    expect(schemas.get(name)?.additionalProperties).toBe(false);
});

it('qbt_delete_torrent answers the word for every torrent with an error', async () => {
    const calls = fakeFetch({'POST /api/v2/torrents/delete': null});
    for (const options of [{}, {deleteFiles: true}]) {
        const {text, isError} = await call('qbt_delete_torrent', {hash: 'all', ...options});
        expect(isError).toBe(true);
        expect(text).toContain('hash must be the "hash" of one torrent');
    }
    expect(calls).toEqual([]);
});

describe('a service that fails', () => {
    const failing = (answer: () => Promise<Response>): Call[] => {
        const calls: Call[] = [];
        vi.stubGlobal('fetch', (input: string, {method = 'GET'}: RequestInit = {}) => {
            calls.push({method, path: input, body: undefined, headers: {}});
            return answer();
        });
        return calls;
    };

    it.each(all)('%s %j reports an error status', async (name, args, readsFirst) => {
        const calls = failing(() => Promise.resolve(status(500, 'broken')));
        const {text, isError} = await call(name, args);
        expect(isError).toBe(true);
        expect(text).toContain(services[name.split('_')[0] ?? '']);
        expect(text).toContain('500: broken');
        expect(text).not.toContain('-key');
        if (readsFirst) expect(writes(calls)).toEqual([]);
    });

    const isWrite = (route: string): boolean => !route.startsWith('GET');
    const readThenWrite = others.filter(([, , routes]) =>
        Object.keys(routes).some(isWrite) && !Object.keys(routes).every(isWrite));

    it.each(readThenWrite)('%s %j reports a change that fails', async (name, args, routes) => {
        const calls = fakeFetch(Object.fromEntries(Object.entries(routes).map(([route, answer]) =>
            [route, isWrite(route) ? status(500, 'broken') : answer])));
        const {text, isError} = await call(name, args);
        expect(isError).toBe(true);
        expect(text).toContain('500: broken');
        expect(writes(calls)).toHaveLength(1);
    });

    it.each(all)('%s %j reports that it is down', async (name, args, readsFirst) => {
        const cause = Object.assign(new Error('refused'), {code: 'ECONNREFUSED'});
        const calls = failing(() => Promise.reject(new TypeError('fetch failed', {cause})));
        const {text, isError} = await call(name, args);
        expect(isError).toBe(true);
        expect(text).toBe(`${services[name.split('_')[0] ?? '']} can't be reached (ECONNREFUSED)`);
        expect(calls).not.toEqual([]);
        if (readsFirst) expect(writes(calls)).toEqual([]);
    });
});
