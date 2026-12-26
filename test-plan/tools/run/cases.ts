// The test cases of test-plan/tools/plan.md that no unit test covers, by their number. run.sh
// starts the app and runs this; the results go to the folder given as argument.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {ADDRESS, caller, connect, FAKES, TOKEN} from '../../../e2e/helpers.ts';
import {
    Answer, checkUnitTests, Checks, readPlan, received, standIn, startStandIn, writes
} from './harness.ts';
import type {Request, Routes} from './harness.ts';

type Args = Record<string, unknown>;
interface Reply {text: string; isError: boolean}

for (const address of [ADDRESS, FAKES]) {
    if (!['127.0.0.1', 'localhost'].includes(new URL(address).hostname)) {
        throw new Error(`${address} is not on this computer`);
    }
}
const out = process.argv[2];
if (out === undefined) throw new Error('usage: cases.ts <folder for the results> (run run.sh)');

const plan = readPlan(fileURLToPath(new URL('../plan.md', import.meta.url)));
const stop = await startStandIn();
for (let left = 100; !await fetch(`${ADDRESS}/health`).then((r) => r.ok, () => false); left--) {
    if (left === 0) throw new Error('the app does not answer');
    await new Promise((done) => { setTimeout(done, 200); });
}
const client = await connect();
const {tools} = await client.listTools();

const call = async (name: string, args: Args = {}): Promise<Reply> => {
    const {content, isError} = await caller(client)(name, args);
    return {text: content[0]?.text ?? '', isError: isError === true};
};
const json = (reply: Reply): unknown => {
    try {
        return JSON.parse(reply.text);
    } catch {
        return reply.text;
    }
};
/** "METHOD /path" of everything asked for. */
const asked = (): string[] => received().map((r) => `${r.method} ${r.path}`);

/** Calls a tool that must work, and gives the one request that matters. */
const good = async (
    c: Checks, routes: Routes, name: string, args: Args, wanted: string
): Promise<Request | undefined> => {
    standIn(routes);
    const reply = await call(name, args);
    c.ok(!reply.isError, `${name} ${JSON.stringify(args)}: ${reply.text}`);
    const found = received().filter((r) => `${r.method} ${r.path}` === wanted);
    c.equal(`${name}: number of ${wanted}`, found.length, 1);
    return found[0];
};
/** Calls a tool that must answer with an error and send nothing. */
const refused = async (c: Checks, name: string, args: Args): Promise<void> => {
    standIn({});
    const {isError} = await call(name, args);
    c.ok(isError && received().length === 0,
        `${name} ${JSON.stringify(args)}: not refused, asked for ${lastAsked()}`);
};
const lastAsked = (): string => {
    const last = received().at(-1);
    if (!last) return 'nothing';
    // AniList's query is long and always the same.
    const body = last.path === '/anilist' ? variables(last) : last.body;
    return `${last.method} ${last.path} ${JSON.stringify(body ?? last.query)}`;
};
/** For a word that doesn't exist: fine when refused, and when the service gets it as it is. */
const refusedOrPassedOn = async (
    c: Checks, routes: Routes, name: string, args: Args, word: string,
    where: (r: Request) => unknown
): Promise<string> => {
    standIn(routes);
    const {isError, text} = await call(name, args);
    const passedOn = received().some((r) => where(r) === word);
    // Another error, such as an answer that is missing here, is no refusal: that names the input.
    const input = Object.keys(args).find((k) => args[k] === word) ?? word;
    const refusal = isError && !passedOn && writes().length === 0 && text.includes(input);
    c.ok(refusal || (passedOn && !isError),
        `${name} neither refuses "${word}" nor passes it on: `
        + (isError ? text : lastAsked()));
    return refusal ? 'refused' : 'passed on';
};
/** An empty list must arrive as it is. */
const empty = async (
    c: Checks, routes: Routes, name: string, args: Args, wanted: unknown
): Promise<void> => {
    standIn(routes);
    const reply = await call(name, args);
    c.ok(!reply.isError, `${name} ${JSON.stringify(args)}: ${reply.text}`);
    c.equal(`${name} ${JSON.stringify(args)}`, json(reply), wanted);
};

// ---- Sonarr and Radarr ----

const LIST_PATHS = {
    queue: 'queue', calendar: 'calendar', missing: 'wanted/missing', health: 'health',
    disk_space: 'diskspace', tags: 'tag', release_profiles: 'releaseprofile'
};
const none = {page: 1, totalRecords: 0, records: []};
const setup = (app: string): Routes => ({
    [`GET /${app}/api/v3/tag`]: [{id: 1, label: 'made-up'}],
    [`GET /${app}/api/v3/qualityprofile`]: [{id: 4}],
    [`GET /${app}/api/v3/rootfolder`]: [{path: '/first'}]
});

const queue = async (c: Checks, app: string, args: Args, wanted: object): Promise<void> => {
    const path = `DELETE /${app}/api/v3/queue/7`;
    const sent = await good(c, {[path]: {}}, `${app}_remove_from_queue`, {queueId: 7, ...args}, path);
    c.equal('query', sent?.query, {removeFromClient: 'true', ...wanted});
};
const calendarDays = async (c: Checks, app: string, days: number): Promise<void> => {
    const path = `GET /${app}/api/v3/calendar`;
    const sent = await good(c, {[path]: []}, `${app}_list`, {type: 'calendar', days}, path);
    const {start = '', end = ''} = sent?.query ?? {};
    c.equal('days', Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000), days);
};
const emptyArr = async (
    c: Checks, app: string, id: string, find: string, history: string, lookup: string
): Promise<void> => {
    const api = `GET /${app}/api/v3`;
    await empty(c, {[`${api}/${lookup}/lookup`]: []}, find, {term: 'x'}, []);
    await empty(c, {[`${api}/history`]: none}, history, {[id]: 1}, none);
    await empty(c, {[`${api}/release`]: []}, `${app}_interactive_search`, {[id]: 1}, []);
    for (const [type, path] of Object.entries(LIST_PATHS)) {
        const nothing = ['queue', 'missing'].includes(type) ? none : [];
        await empty(c, {[`${api}/${path}`]: nothing}, `${app}_list`, {type}, nothing);
    }
};
const library = {id: 9, title: 'Made up', monitored: true, path: '/a', tags: [1, 2]};
const update = async (c: Checks, app: string, args: Args, wanted: object): Promise<void> => {
    const [kind, id, tool] = app === 'sonarr'
        ? ['series', 'seriesId', 'sonarr_update_series'] : ['movie', 'movieId', 'radarr_update_movie'];
    const path = `/${app}/api/v3/${kind}/9`;
    const routes = {...setup(app), [`GET ${path}`]: library, [`PUT ${path}`]: {}};
    const sent = await good(c, routes, tool ?? '', {[id ?? '']: 9, ...args}, `PUT ${path}`);
    c.equal('saved', sent?.body, {...library, ...wanted});
};

// ---- TMDB ----

const names = {genres: [{id: 1, name: 'Action'}, {id: 2, name: 'Drama'}]};
const providers = {results: [
    {provider_id: 8, provider_name: 'Streamer One'}, {provider_id: 9, provider_name: 'Streamer Two'}
]};
const noResults = {page: 1, total_pages: 1, results: []};
const tmdb = (list: Routes = {}): Routes => ({
    'GET /tmdb/genre/movie/list': names, 'GET /tmdb/genre/tv/list': names,
    'GET /tmdb/watch/providers/movie': providers, 'GET /tmdb/watch/providers/tv': providers,
    'GET /tmdb/discover/movie': noResults, 'GET /tmdb/discover/tv': noResults,
    'GET /seerr/api/v1/media': {results: []},
    ...list
});
type Media = 'movie' | 'tv';

/** The question to TMDB's discover list, without its key. */
const question = async (
    c: Checks, name: string, args: Args, media: Media
): Promise<Record<string, string>> => {
    const sent = await good(c, tmdb(), name, args, `GET /tmdb/discover/${media}`);
    return Object.fromEntries(Object.entries(sent?.query ?? {}).filter(([k]) => k !== 'api_key'));
};

/** The table in the plan: an input, others that it needs, and what is added to the question. */
const filters = (media: Media): [Args, Record<string, string>][] => {
    const [year, date] = media === 'movie'
        ? ['primary_release_year', 'primary_release_date'] : ['first_air_date_year', 'first_air_date'];
    const both = ['action', 'Drama'];
    return [
        [{genres: both}, {with_genres: '1,2'}],
        [{exclude_genres: ['Drama']}, {without_genres: '2'}],
        [{genre_match: 'any', genres: both}, {with_genres: '1|2'}],
        [{genre_match: 'all', genres: both}, {with_genres: '1,2'}],
        [{countries: ['US', 'GB']}, {with_origin_country: 'US,GB'}],
        [{exclude_countries: ['JP', 'KR']}, {without_origin_country: 'JP,KR'}],
        [{min_rating: 6.5}, {'vote_average.gte': '6.5'}],
        [{max_rating: 9}, {'vote_average.lte': '9'}],
        [{min_votes: 0}, {'vote_count.gte': '0'}],
        [{min_votes: 10}, {'vote_count.gte': '10'}],
        [{original_language: 'ja'}, {with_original_language: 'ja'}],
        [{runtime_gte: 80}, {'with_runtime.gte': '80'}],
        [{runtime_lte: 120}, {'with_runtime.lte': '120'}],
        [{watch_providers: ['streamer one', 'Streamer Two']},
            {with_watch_providers: '8|9', watch_region: 'US'}],
        [{watch_region: 'CA', watch_providers: ['Streamer One']},
            {with_watch_providers: '8', watch_region: 'CA'}],
        [{sort_by: 'vote_average.desc'}, {sort_by: 'vote_average.desc'}],
        [{year: 2020}, {[year]: '2020'}],
        [{year_gte: 2019}, {[`${date}.gte`]: '2019-01-01'}],
        [{year_lte: 2021}, {[`${date}.lte`]: '2021-12-31'}],
        [{page: 2}, {page: '2'}],
        ...(media === 'tv' ? [] : [
            [{certification: 'PG'}, {certification: 'PG', certification_country: 'US'}],
            [{certification_country: 'CA', certification: 'PG'},
                {certification: 'PG', certification_country: 'CA'}]
        ] as [Args, Record<string, string>][])
    ];
};
const everyFilter = async (c: Checks, name: string, base: Args, media: Media): Promise<string> => {
    const plain = await question(c, name, base, media);
    const tried = new Set<string>();
    for (const [args, added] of filters(media)) {
        Object.keys(args).forEach((k) => tried.add(k));
        c.equal(`${name} ${JSON.stringify(args)}`,
            await question(c, name, {...base, ...args}, media), {...plain, ...added});
    }
    if (media === 'tv' && name !== 'tmdb_discover_tv') {
        for (const input of ['certification', 'certification_country']) {
            await refused(c, name, {...base, [input]: 'CA'});
        }
    }
    const inputs = tools.find((t) => t.name === name)?.inputSchema.properties ?? {};
    const missed = Object.keys(inputs).filter((k) => !tried.has(k) && k !== 'type'
        && !(media === 'tv' && k.startsWith('certification')));
    c.equal(`${name}: inputs not tried`, missed, []);
    return `${tried.size} inputs`;
};
/** The four tools with TMDB's filters. */
const FILTERED: [string, Args, Media][] = [
    ['tmdb_discover_movie', {}, 'movie'],
    ['tmdb_discover_tv', {}, 'tv'],
    ['tmdb_discover_page', {type: 'popular_movies', page: 1}, 'movie'],
    ['tmdb_discover_ui', {type: 'popular_tv'}, 'tv']
];
const TMDB_LISTS: Record<string, string> = {
    trending: 'trending/all/week', trending_day: 'trending/all/day',
    trending_movies: 'trending/movie/week', trending_movies_day: 'trending/movie/day',
    trending_tv: 'trending/tv/week', trending_tv_day: 'trending/tv/day',
    popular_movies: 'discover/movie', popular_tv: 'discover/tv',
    upcoming: 'discover/movie', airing_tv: 'discover/tv',
    top_rated_movies: 'movie/top_rated', top_rated_tv: 'tv/top_rated'
};
const emptyTmdbPages = async (c: Checks, name: string, args: Args): Promise<void> => {
    for (const [type, path] of Object.entries(TMDB_LISTS)) {
        standIn(tmdb({[`GET /tmdb/${path}`]: noResults}));
        const reply = await call(name, {type, ...args});
        c.ok(!reply.isError, `${name} ${type}: ${reply.text}`);
        const {items, totalPages} = json(reply) as {items?: unknown; totalPages?: unknown};
        c.equal(`${name} ${type}`, {items, totalPages}, {items: [], totalPages: 1});
    }
};
/** The years that the page shows for titles with these dates. */
const years = async (c: Checks, titles: object[]): Promise<unknown[]> => {
    const results = titles.map((title, i) => ({id: i + 1, title: 'Made up', ...title}));
    standIn(tmdb({'GET /tmdb/discover/movie': {...noResults, results}}));
    const reply = await call('tmdb_discover_page', {type: 'upcoming', page: 1});
    c.ok(!reply.isError, reply.text);
    return (json(reply) as {items: {yr?: unknown}[]}).items.map((item) => item.yr ?? null);
};

// ---- AniList ----

const noAnime = {'POST /anilist': {data: {Page: {pageInfo: {hasNextPage: false}, media: []}}}};
const variables = (r: Request | undefined): Args =>
    (r?.body as {variables?: Args} | undefined)?.variables ?? {};
const ANILIST_PAGES: Args[] = [
    {type: 'trending'}, {type: 'popular'}, {type: 'seasonal'}, {type: 'search', query: 'x'}
];

// ---- The test cases ----

const cases: Record<string, (c: Checks) => Promise<string | undefined>> = {
    'TC-01': async (c) => {
        const known = new Set(plan.cases.map(({id}) => id));
        c.equal('test cases with the same number', plan.cases.length, known.size);
        c.equal('unit tests that the plan names',
            plan.cases.flatMap(({tests}) => tests).length, plan.mentions);
        c.equal('tools', [...plan.inventory.keys()].sort(), tools.map((t) => t.name).sort());
        let inputs = 0;
        for (const tool of tools) {
            const planned = plan.inventory.get(tool.name) ?? new Map<string, string[]>();
            const offered = Object.keys(tool.inputSchema.properties ?? {});
            inputs += offered.length;
            c.equal(`${tool.name}: inputs`,
                [...planned.keys()].filter((k) => k !== '').sort(), offered.sort());
            for (const [input, ids] of planned) {
                c.ok(ids.length > 0 && ids.every((id) => known.has(id)),
                    `${tool.name} ${input}: no test case, or an unknown one (${ids.join(', ')})`);
            }
        }
        return Promise.resolve(`${tools.length} tools, ${inputs} inputs`);
    },
    'TC-02': async (c) => {
        standIn({});
        const tokens = {none: undefined, wrong: 'Bearer wrong', MCP_AUTH_TOKEN: `Bearer ${TOKEN}`};
        for (const {name} of tools) {
            for (const [which, token] of Object.entries(tokens)) {
                const res = await fetch(`${ADDRESS}/mcp`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json, text/event-stream',
                        ...(token === undefined ? {} : {Authorization: token})
                    },
                    body: JSON.stringify({
                        jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: {}}
                    })
                });
                c.equal(`${name}, token: ${which}`, res.status, 401);
            }
        }
        c.equal('asked for', asked(), []);
        return `${tools.length * 3} calls, 401 each`;
    },
    'TC-09': async (c) => {
        const page = new Answer(200, '<!DOCTYPE html><title>Sign in</title>', 'text/html');
        const reads: [string, string, Args, string][] = [
            ['Sonarr', 'sonarr_list', {type: 'health'}, 'GET /sonarr/api/v3/health'],
            ['Radarr', 'radarr_list', {type: 'health'}, 'GET /radarr/api/v3/health'],
            ['Seerr', 'seerr_get_requests', {}, 'GET /seerr/api/v1/request'],
            ['qBittorrent', 'qbt_list_torrents', {}, 'GET /qbt/api/v2/torrents/info'],
            ['TMDB', 'tmdb_discover_movie', {}, 'GET /tmdb/discover/movie'],
            ['AniList', 'anilist_discover', {type: 'trending'}, 'POST /anilist']
        ];
        for (const [service, name, args, route] of reads) {
            standIn({[route]: page});
            const {text, isError} = await call(name, args);
            c.ok(isError, `${name}: not an error, but ${text}`);
            c.ok(text.includes(service), `${name}: doesn't name ${service}: ${text}`);
            c.ok(!/<title>|127\.0\.0\.1|-key/.test(text), `${name}: too much: ${text}`);
        }
        return '6 services';
    },

    'TC-33': async (c) => {
        const path = 'GET /sonarr/api/v3/wanted/missing';
        const sent = await good(c, {[path]: none}, 'sonarr_list', {type: 'missing', pageSize: 1}, path);
        c.equal('pageSize', sent?.query.pageSize, '1');
        return undefined;
    },
    'TC-34': async (c) => {
        const path = 'POST /sonarr/api/v3/series';
        const args = {tvdbId: 3, title: 'Made up', tags: ['made-up'], searchOnAdd: false};
        const sent = await good(c, {...setup('sonarr'), [path]: {}}, 'sonarr_add_series', args, path);
        c.equal('addOptions', (sent?.body as {addOptions?: unknown} | undefined)?.addOptions,
            {searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false, monitor: 'all'});
        return undefined;
    },
    'TC-35': async (c) => {
        await queue(c, 'sonarr', {blocklist: true}, {blocklist: 'true', skipRedownload: 'false'});
        return undefined;
    },
    'TC-36': async (c) => {
        await queue(c, 'sonarr', {skipRedownload: true}, {blocklist: 'false', skipRedownload: 'true'});
        return undefined;
    },
    'TC-37': async (c) => {
        await emptyArr(c, 'sonarr', 'episodeId', 'sonarr_find_series', 'sonarr_get_episode_history', 'series');
        return undefined;
    },
    'TC-38': async (c) => {
        await update(c, 'sonarr', {tags: []}, {tags: []});
        return undefined;
    },
    'TC-39': async (c) => {
        await calendarDays(c, 'sonarr', 0);
        return undefined;
    },

    'TC-56': async (c) => {
        await calendarDays(c, 'radarr', 3);
        return undefined;
    },
    'TC-57': async (c) => {
        const path = 'POST /radarr/api/v3/movie';
        const chosen = {qualityProfileId: 8, rootFolderPath: '/chosen'};
        const args = {tmdbId: 3, title: 'Made up', tags: ['made-up'], ...chosen};
        const sent = await good(c, {...setup('radarr'), [path]: {}}, 'radarr_add_movie', args, path);
        const {qualityProfileId, rootFolderPath} = (sent?.body ?? {}) as Args;
        c.equal('added with', {qualityProfileId, rootFolderPath}, chosen);
        return undefined;
    },
    'TC-58': async (c) => {
        await queue(c, 'radarr', {blocklist: true}, {blocklist: 'true', skipRedownload: 'false'});
        return undefined;
    },
    'TC-59': async (c) => {
        await queue(c, 'radarr', {skipRedownload: true}, {blocklist: 'false', skipRedownload: 'true'});
        return undefined;
    },
    'TC-60': async (c) => {
        await emptyArr(c, 'radarr', 'movieId', 'radarr_find_movie', 'radarr_get_movie_history', 'movie');
        return undefined;
    },
    'TC-61': async (c) => {
        await update(c, 'radarr', {tags: []}, {tags: []});
        return undefined;
    },
    'TC-62': async (c) => {
        const args = {minimumAvailability: 'released'};
        await update(c, 'radarr', args, args);
        return undefined;
    },
    'TC-63': async (c) => {
        const path = '/radarr/api/v3/movie/9';
        const args = {movieId: 9, minimumAvailability: 'relesed'};
        return refusedOrPassedOn(c, {[`GET ${path}`]: library, [`PUT ${path}`]: {}},
            'radarr_update_movie', args, 'relesed',
            (r) => (r.body as Args | undefined)?.minimumAvailability);
    },

    'TC-74': async (c) => {
        const path = 'GET /qbt/api/v2/torrents/info';
        const words = ['all', 'downloading', 'seeding', 'completed', 'paused', 'stalled', 'error'];
        for (const filter of words) {
            const sent = await good(c, {[path]: []}, 'qbt_list_torrents', {filter}, path);
            c.equal(filter, sent?.query, {filter});
        }
        return `${words.length} words`;
    },
    'TC-75': async (c) => refusedOrPassedOn(c, {'GET /qbt/api/v2/torrents/info': []},
        'qbt_list_torrents', {filter: 'stoped'}, 'stoped', (r) => r.query.filter),
    'TC-76': async (c) => refusedOrPassedOn(c, {'GET /qbt/api/v2/torrents/info': []},
        'qbt_list_torrents', {filter: 'all&hashes=x'}, 'all&hashes=x', (r) => r.query.filter),
    'TC-77': async (c) => {
        const path = 'POST /qbt/api/v2/torrents/delete';
        const args = {hash: 'abc', deleteFiles: true};
        const sent = await good(c, {[path]: {}}, 'qbt_delete_torrent', args, path);
        c.equal('form', sent?.body, {hashes: 'abc', deleteFiles: 'true'});
        return undefined;
    },
    'TC-78': async (c) => {
        await refused(c, 'qbt_delete_torrent', {hash: 'all'});
        return undefined;
    },
    'TC-79': async (c) => {
        for (const hash of ['abc|def', '']) await refused(c, 'qbt_delete_torrent', {hash});
        return undefined;
    },
    'TC-80': async (c) => {
        await empty(c, {'GET /qbt/api/v2/torrents/info': []}, 'qbt_list_torrents', {}, []);
        return undefined;
    },
    'TC-81': async (c) => {
        const path = 'POST /qbt/api/v2/torrents/add';
        const args = {url: 'magnet:?xt=made-up', paused: false};
        const sent = await good(c, {[path]: {}}, 'qbt_add_torrent', args, path);
        c.equal('form', sent?.body, {urls: 'magnet:?xt=made-up'});
        return undefined;
    },

    'TC-98': async (c) => {
        const path = 'GET /seerr/api/v1/search';
        const sent = await good(c, {[path]: noResults}, 'seerr_search', {query: 'x', page: 2}, path);
        c.equal('query', sent?.query, {query: 'x', page: '2'});
        return undefined;
    },
    'TC-99': async (c) => {
        const path = 'GET /seerr/api/v1/request';
        const words = ['all', 'approved', 'pending', 'declined', 'processing', 'available'];
        for (const filter of words) {
            const sent = await good(c, {[path]: noResults}, 'seerr_get_requests', {filter}, path);
            c.equal(filter, sent?.query.filter, filter);
        }
        return `${words.length} words`;
    },
    'TC-100': async (c) => {
        const path = 'GET /seerr/api/v1/request';
        const sent = await good(c, {[path]: noResults}, 'seerr_get_requests', {pageSize: 1}, path);
        c.equal('take', sent?.query.take, '1');
        return undefined;
    },
    'TC-101': async (c) => refusedOrPassedOn(c, {'GET /seerr/api/v1/request': noResults},
        'seerr_get_requests', {filter: 'pendin'}, 'pendin', (r) => r.query.filter),
    'TC-102': async (c) => refusedOrPassedOn(c, {'GET /seerr/api/v1/request': noResults},
        'seerr_get_requests', {filter: 'all&take=1'}, 'all&take=1', (r) => r.query.filter),
    'TC-103': async (c) => {
        const api = 'GET /seerr/api/v1';
        const nothing = {page: 1, totalPages: 0, results: []};
        await empty(c, {[`${api}/search`]: nothing}, 'seerr_search', {query: 'x'}, nothing);
        await empty(c, {[`${api}/request`]: nothing}, 'seerr_get_requests', {}, nothing);
        await empty(c, {[`${api}/tv/5/recommendations`]: nothing},
            'seerr_recommendations', {tmdbId: 5, mediaType: 'tv'}, nothing);
        const lists = {
            trending: 'trending', popular_movies: 'movies', popular_tv: 'tv', upcoming: 'movies/upcoming'
        };
        for (const [type, path] of Object.entries(lists)) {
            await empty(c, {
                [`${api}/discover/${path}`]: nothing,
                [`${api}/settings/main`]: {}, [`${api}/blocklist`]: {results: []}
            }, 'seerr_discover', {type}, nothing);
        }
        return undefined;
    },

    'TC-117': async (c) => {
        const args = {query: 'x', page: 2};
        const sent = await good(c, noAnime, 'anilist_search', args, 'POST /anilist');
        c.equal('variables', variables(sent), {search: 'x', page: 2, perPage: 10});
        return undefined;
    },
    'TC-118': async (c) => {
        for (const [perPage, wanted] of [[1, 1], [50, 50], [51, 50]]) {
            const args = {query: 'x', perPage};
            const sent = await good(c, noAnime, 'anilist_search', args, 'POST /anilist');
            c.equal(`perPage ${perPage}`, variables(sent).perPage, wanted);
        }
        return undefined;
    },
    'TC-119': async (c) => refusedOrPassedOn(c, noAnime,
        'anilist_ui_page', {type: 'trending', page: 1, sort: 'titel'}, 'titel',
        (r) => (variables(r).sort as string[] | undefined)?.[0]),
    'TC-120': async (c) => {
        for (const args of ANILIST_PAGES) {
            if (args.type !== 'search') await empty(c, noAnime, 'anilist_discover', args, []);
            await empty(c, noAnime, 'anilist_ui_page', {...args, page: 1},
                {type: args.type, page: 1, hasNextPage: false, items: []});
        }
        await empty(c, noAnime, 'anilist_search', {query: 'x'}, []);
        return undefined;
    },
    'TC-121': async (c) => refusedOrPassedOn(c, noAnime,
        'anilist_discover', {type: 'seasonal', season: 'AUTUMN'}, 'AUTUMN',
        (r) => variables(r).season),

    'TC-140': async (c) => {
        const args = {certification: 'PG', certification_country: 'CA'};
        const sent = await question(c, 'tmdb_discover_movie', args, 'movie');
        c.equal('country', sent.certification_country, 'CA');
        return undefined;
    },
    'TC-141': async (c) => {
        // A country that no other test case uses: the app keeps the providers for a day.
        const args = {watch_providers: ['Streamer One'], watch_region: 'NZ'};
        const sent = await question(c, 'tmdb_discover_movie', args, 'movie');
        c.equal('region', [sent.watch_region, sent.with_watch_providers], ['NZ', '8']);
        const lookup = received().find((r) => r.path === '/tmdb/watch/providers/movie');
        c.equal('looked up in', lookup?.query.watch_region, 'NZ');
        return undefined;
    },
    'TC-142': async (c) => everyFilter(c, 'tmdb_discover_tv', {}, 'tv'),
    'TC-143': async (c) => {
        const movies = await everyFilter(c, 'tmdb_discover_page', {type: 'popular_movies', page: 1}, 'movie');
        const shows = await everyFilter(c, 'tmdb_discover_page', {type: 'popular_tv', page: 1}, 'tv');
        return `movies ${movies}, shows ${shows}`;
    },
    'TC-145': async (c) => {
        for (const [name, base] of FILTERED) {
            standIn(tmdb());
            const args = {...base, genres: ['Action', 'Drama'], genre_match: 'some'};
            const {isError} = await call(name, args);
            const sent = received().find((r) => r.path.startsWith('/tmdb/discover/'));
            c.ok(isError, `${name}: not refused, asks for with_genres=${sent?.query.with_genres}`);
        }
        return undefined;
    },
    'TC-146': async (c) => {
        for (const [name, base] of FILTERED) {
            for (const [input, wanted] of [
                ['max_rating', 'vote_average.lte'], ['runtime_lte', 'with_runtime.lte']
            ] as const) {
                standIn(tmdb());
                const {isError} = await call(name, {...base, [input]: 0});
                const sent = received().find((r) => r.path.startsWith('/tmdb/discover/'));
                c.ok(isError || sent?.query[wanted] === '0', `${name}: ${input} 0 is left out`);
            }
        }
        return undefined;
    },
    'TC-147': async (c) => {
        const nothing = {page: 1, total_pages: 0, results: []};
        await empty(c, tmdb(), 'tmdb_discover_movie', {}, nothing);
        await empty(c, tmdb(), 'tmdb_discover_tv', {}, nothing);
        await emptyTmdbPages(c, 'tmdb_discover_page', {page: 1});
        return undefined;
    },
    'TC-148': async (c) => {
        const results: string[] = [];
        for (const [name, base] of FILTERED) {
            results.push(await refusedOrPassedOn(c, tmdb(), name,
                {...base, sort_by: 'popularty.desc'}, 'popularty.desc', (r) => r.query.sort_by));
        }
        return [...new Set(results)].join(', ');
    },
    'TC-149': async (c) => {
        c.equal('years', await years(c, [{release_date: ''}, {}]), [null, null]);
        return undefined;
    },
    'TC-150': async (c) => {
        c.equal('years of 2024-01-01 and 2024-01-02',
            await years(c, [{release_date: '2024-01-01'}, {release_date: '2024-01-02'}]), [2024, 2024]);
        return undefined;
    },

    'TC-166': async (c) => {
        for (const [type, path] of Object.entries(TMDB_LISTS)) {
            const routes = tmdb({[`GET /tmdb/${path}`]: noResults});
            const sent = await good(c, routes, 'tmdb_discover_ui', {type, page: 2}, `GET /tmdb/${path}`);
            c.equal(`${type}: page`, sent?.query.page, '2');
        }
        return `${Object.keys(TMDB_LISTS).length} types`;
    },
    'TC-167': async (c) => {
        const movies = await everyFilter(c, 'tmdb_discover_ui', {type: 'popular_movies'}, 'movie');
        const shows = await everyFilter(c, 'tmdb_discover_ui', {type: 'popular_tv'}, 'tv');
        return `movies ${movies}, shows ${shows}`;
    },
    'TC-168': async (c) => {
        for (const [app, args] of [['sonarr', {episodeId: 1}], ['radarr', {movieId: 1}]] as const) {
            for (const [count, wanted] of [[49, 49], [50, 50], [51, 50]] as const) {
                const releases = Array.from({length: count}, (_, i) => ({guid: `g${i}`}));
                standIn({[`GET /${app}/api/v3/release`]: releases});
                const shown = json(await call(`${app}_interactive_search_ui`, args)) as {g: string}[];
                c.equal(`${app}, ${count} releases`, shown.map((r) => r.g),
                    releases.slice(0, wanted).map((r) => r.guid));
            }
        }
        return undefined;
    },
    'TC-169': async (c) => {
        await empty(c, {'GET /sonarr/api/v3/release': []}, 'sonarr_interactive_search_ui', {episodeId: 1}, []);
        await empty(c, {'GET /radarr/api/v3/release': []}, 'radarr_interactive_search_ui', {movieId: 1}, []);
        await emptyTmdbPages(c, 'tmdb_discover_ui', {});
        for (const args of ANILIST_PAGES) {
            await empty(c, noAnime, 'anilist_discover_ui', args,
                {type: args.type, page: 1, hasNextPage: false, items: []});
        }
        return undefined;
    }
};

// ---- Run them, in the order of the plan ----

const unitTests = JSON.parse(readFileSync(`${out}/unit-tests.json`, 'utf-8')) as
    Parameters<typeof checkUnitTests>[1];
const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const rows: string[] = [];
const totals: Record<string, number> = {PASS: 0, FAIL: 0, SKIPPED: 0};
const planned = new Set(plan.cases.map(({id}) => id));
const failures = Object.keys(cases).filter((id) => !planned.has(id))
    .map((id) => `${id} is not in the plan`);

for (const {id, subject, tests, skipped} of plan.cases) {
    const c = new Checks();
    const run = cases[id];
    let evidence = '';
    if (skipped) {
        evidence = 'see the plan';
    } else if (tests.length > 0) {
        evidence = checkUnitTests(c, unitTests, tests);
    } else if (run) {
        const more = await run(c).catch((err: unknown) => { c.ok(false, String(err)); });
        evidence = `${c.count} check${c.count === 1 ? '' : 's'}${more === undefined ? '' : `; ${more}`}`;
    } else {
        c.ok(false, 'the plan names no unit test and cases.ts has no function for it');
    }
    const result = skipped ? 'SKIPPED' : c.failed.length > 0 ? 'FAIL' : 'PASS';
    totals[result] = (totals[result] ?? 0) + 1;
    if (result === 'FAIL') evidence = `${c.failed.length} of ${c.count} checks: ${c.failed[0]}`;
    failures.push(...c.failed.map((f) => `${id} ${f}`));
    rows.push(`| ${id} | ${cell(subject)} | ${result} | ${cell(evidence)} |`);
}
writeFileSync(`${out}/results.md`,
    `| TC | Subject | Result | Evidence |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n`);
await client.close();
stop();
console.log(failures.join('\n'));
console.log(`${totals.PASS} PASS, ${totals.FAIL} FAIL, ${totals.SKIPPED} SKIPPED; see ${out}/results.md`);
process.exitCode = failures.length > 0 ? 1 : 0;
