import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {readFileSync} from 'node:fs';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {ALL_TOOLS, createMcpServer, TOOL_COUNT} from './server.js';
import {fakeFetch, status} from './testing/fetch.js';
import {ANILIST_PAGE_TYPES} from './tools/anilist.js';
import {TMDB_PAGE_TYPES} from './tools/tmdb.js';

// The UI pages are build output; the end-to-end tests cover the real ones.
vi.mock('node:fs', () => ({readFileSync: vi.fn((path: string) => `page ${path.split('/').at(-2)}`)}));

let client: Client;
beforeEach(async () => {
    client = new Client({name: 'test', version: '0'});
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer().connect(a), client.connect(b)]);
});

interface Answer {text: string; isError: boolean}

const call = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    const result = await client.callTool({name, arguments: args});
    const [first] = result.content as {text: string}[];
    return {text: first?.text ?? '', isError: result.isError === true};
};

describe('tools', () => {
    it('offers every tool once, with a description', async () => {
        const {tools} = await client.listTools();
        expect(tools).toHaveLength(TOOL_COUNT);
        expect(new Set(tools.map((t) => t.name)).size).toBe(TOOL_COUNT);
        expect(tools.filter((t) => !t.description)).toEqual([]);
        expect(TOOL_COUNT).toBeGreaterThan(ALL_TOOLS.length);
    });

    it('answers with JSON, and with the message when something fails', async () => {
        fakeFetch({'GET /api/v3/health': [{ok: 1}]});
        await expect(call('sonarr_list', {type: 'health'})).resolves.toEqual({text: JSON.stringify([{ok: 1}], null, 2), isError: false});
        fakeFetch({'GET /api/v3/tag': status(500, 'broken')});
        await expect(call('sonarr_list', {type: 'tags'})).resolves.toEqual({text: 'Sonarr GET /tag → 500: broken', isError: true});
    });
});

describe('UI tools', () => {
    it('reads the pages from disk once, however many servers are built', async () => {
        vi.mocked(readFileSync).mockClear();
        vi.resetModules();
        const fresh = await import('./server.js');
        fresh.createMcpServer();
        fresh.createMcpServer();
        expect(readFileSync).toHaveBeenCalledTimes(4);
    });

    it.each([['sonarr', {episodeId: 1}], ['radarr', {movieId: 1}]])('%s releases are short and leave out rejected ones', async (app, args) => {
        const release = {title: 'T', quality: {quality: {name: 'HD'}}, size: 1, seeders: 2, releaseGroup: 'G', indexer: 'I', guid: 'g', indexerId: 3, protocol: 'torrent'};
        fakeFetch({'GET /api/v3/release': [release, {guid: 'h'}, {guid: 'i', rejected: true}]});
        const {text} = await call(`${app}_interactive_search_ui`, args);
        expect(JSON.parse(text)).toEqual([
            {t: 'T', q: 'HD', s: 1, se: 2, rg: 'G', idx: 'I', g: 'g', iid: 3, p: 'torrent'},
            {q: '?', g: 'h'}
        ]);
    });

    it('TMDB pages use the filters', async () => {
        const calls = fakeFetch({'GET /3/discover/movie': {page: 1, total_pages: 1, results: []}, 'GET /api/v1/media': {}});
        const {text} = await call('tmdb_discover_ui', {type: 'popular_movies', min_rating: 7});
        expect(JSON.parse(text)).toMatchObject({type: 'popular_movies', items: []});
        expect(calls.some((c) => c.path.includes('vote_average.gte=7'))).toBe(true);
    });

    it.each([
        ['tmdb', TMDB_PAGE_TYPES], ['anilist', ANILIST_PAGE_TYPES]
    ])('%s has one page tool, which names its types', async (app, types) => {
        const {tools} = await client.listTools();
        const pages = tools.filter((t) => t.name.startsWith(`${app}_`) && t.name.endsWith('_ui'));
        expect(pages.map((t) => t.name)).toEqual([`${app}_discover_ui`]);
        expect(pages[0]?.inputSchema).toMatchObject({required: ['type'], properties: {type: {enum: types}}});
        for (const type of types) expect(pages[0]?.description).toMatch(new RegExp(`\\b${type}\\b`));
    });

    it.each([
        ['tmdb_discover_ui', {type: 'trending', min_rating: 7}, 'Type "trending" has no filters, got min_rating'],
        ['anilist_discover_ui', {type: 'popular', year: 2019}, 'year works only with type "seasonal", not "popular"'],
        ['anilist_discover_ui', {type: 'search'}, 'query is required for type=search']
    ])('%s refuses %j', async (tool, args, message) => {
        const calls = fakeFetch({});
        const answer = await call(tool, args);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain(message);
        expect(calls).toEqual([]);
    });

    it('offers a content rating for movies only', async () => {
        const {tools} = await client.listTools();
        const ratings = tools.flatMap((t) => Object.entries(t.inputSchema.properties ?? {})
            .filter(([name]) => name.startsWith('certification'))
            .map(([name, prop]) => [`${t.name} ${name}`, (prop as {description: string}).description] as const));
        expect(ratings.map(([name]) => name).sort()).toEqual(
            ['tmdb_discover_movie', 'tmdb_discover_page', 'tmdb_discover_ui']
                .flatMap((tool) => [`${tool} certification`, `${tool} certification_country`])
        );
        for (const [name, description] of ratings) {
            expect(description, name).toContain('movies only');
            expect(description, name).not.toContain('TV-');
        }
        const calls = fakeFetch({});
        const {text, isError} = await call('tmdb_discover_tv', {certification: 'TV-MA'});
        expect(isError).toBe(true);
        expect(text).toContain('"certification"');
        expect(calls).toEqual([]);
    });

    it('TMDB pages name the date to sort by for movies and for TV', async () => {
        const {tools} = await client.listTools();
        for (const name of ['tmdb_discover_ui', 'tmdb_discover_page']) {
            const sort = tools.find((t) => t.name === name)?.inputSchema.properties?.sort_by;
            expect((sort as {description: string}).description, name)
                .toMatch(/primary_release_date\.desc for movies.*first_air_date\.desc for TV/);
        }
    });

    it('AniList pages work', async () => {
        fakeFetch({'POST /': {data: {Page: {pageInfo: {hasNextPage: false}, media: [{id: 1, title: {romaji: 'R'}}]}}}});
        const {text} = await call('anilist_discover_ui', {type: 'search', query: 'x'});
        expect(JSON.parse(text)).toMatchObject({type: 'search', page: 1, hasNextPage: false, items: [{ro: 'R'}]});
    });

    it.each([
        ['trending', {page: 2}, {page: 2, sort: ['TRENDING_DESC']}],
        ['popular', {}, {page: 1, sort: ['POPULARITY_DESC']}],
        ['seasonal', {season: 'SPRING', year: 2019, page: 3}, {season: 'SPRING', year: 2019, page: 3, sort: ['SCORE_DESC']}],
        ['search', {query: 'x'}, {search: 'x', page: 1, sort: ['SCORE_DESC']}]
    ])('the AniList %s page asks for %j', async (type, args, wanted) => {
        const calls = fakeFetch({'POST /': {data: {Page: {pageInfo: {hasNextPage: false}, media: []}}}});
        await call('anilist_discover_ui', {type, ...args});
        const {variables} = calls[0]?.body as {variables: unknown};
        expect(variables).toEqual({...wanted, perPage: 10});
    });

    // The TMDB and AniList pages pass the arguments they were opened with on to these tools.
    it.each([
        ['tmdb', 'tmdb_discover_page'],
        ['anilist', 'anilist_ui_page']
    ])('%s pages can load more with all their arguments', async (app, more) => {
        const {tools} = await client.listTools();
        const names = (tool: (typeof tools)[number]): string[] =>
            Object.keys(tool.inputSchema.properties ?? {});
        const accepted = tools.filter((t) => t.name === more).flatMap(names);
        const passed = tools
            .filter((t) => t.name.startsWith(`${app}_`) && t.name.endsWith('_ui'))
            .flatMap(names);
        expect(passed).not.toEqual([]);
        expect(accepted).toEqual(expect.arrayContaining(passed));
    });

    it('serves the page that each UI tool names', async () => {
        const {tools} = await client.listTools();
        const uris = new Set(tools
            .map((t) => (t._meta?.ui as {resourceUri?: string} | undefined)?.resourceUri)
            .filter((u) => u !== undefined));
        expect(uris.size).toBe(4);
        for (const uri of uris) {
            const {contents} = await client.readResource({uri});
            const name = uri.split('/').at(-1)?.replace('.html', '');
            expect((contents[0] as {text: string}).text).toBe(`page ${name}`);
        }
    });
});
