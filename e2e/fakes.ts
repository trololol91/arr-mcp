// Stand-ins for the services arr-mcp talks to: made-up data, and a list of the calls received.
// Tests run in parallel, so each looks for its own ids in that list instead of clearing it.
import {createServer} from 'node:http';
import type {IncomingMessage} from 'node:http';

interface Call {method: string; path: string; key: string; body: string}
type Answer = {status: number; body: unknown} | undefined;

const calls: Call[] = [];
const ok = (body: unknown): Answer => ({status: 200, body});

const release = (guid: string, more: object = {}): object => ({
    guid, indexerId: 1, indexer: 'Index', title: `Release ${guid}`, size: 2_147_483_648, seeders: 12,
    releaseGroup: 'GRP', protocol: 'torrent', quality: {quality: {name: 'WEBDL-1080p'}}, ...more
});
const releases = [
    release('good'),
    release('refused', {
        title: 'Release refused.The.Long.Name.Of.A.Show.S01E01.1080p.WEB-DL.DDP5.1.H.264-GROUP',
        releaseGroup: 'LongReleaseGroupName', indexer: 'SomeIndexerWithALongName (Torrent)',
        size: 64_424_509_440, seeders: 12_345, quality: {quality: {name: 'Bluray-1080p Remux'}}
    }),
    release('markup', {title: '<img src=x onerror="document.title=1">', protocol: 'usenet'}),
    release('hidden', {rejected: true, rejections: ['blocklisted']})
];
const movie = (id: number, more: object = {}): object => ({
    id, title: `Movie ${id}`, media_type: 'movie', release_date: '2024-05-01', overview: 'Short.', ...more
});
const anime = (id: number, more: object = {}): object => ({
    id, title: {romaji: `Anime ${id}`, english: null}, episodes: id, status: 'RELEASING', genres: ['Drama'],
    averageScore: id * 10, description: 'Short.', season: 'FALL', seasonYear: 2026, ...more
});

const anilist = (body: string): Answer => {
    const {variables} = JSON.parse(body) as {variables: Record<string, unknown>};
    if ('id' in variables) {
        return ok({data: {Media: {description: 'The "whole"<br>story'}}});
    }
    const page = variables.page as number;
    const sort = (variables.sort as string[] | undefined) ?? [];   // a search has none
    const long = {description: 'd'.repeat(200)};
    const [first, second] = sort.includes('TITLE_ROMAJI')
        ? [[anime(8, long)], [anime(9)]]
        : [[anime(3), anime(7, long)], [anime(5)]];
    const media = page === 1 ? first : second;
    return ok({data: {Page: {pageInfo: {hasNextPage: page === 1}, media}}});
};

const tmdb = (path: string, query: URLSearchParams): Answer => {
    if (path === '/genre/movie/list') return ok({genres: [{id: 1, name: 'Action'}]});
    if (!/^\/(discover|trending)\//.test(path)) return undefined;
    if (query.get('with_genres') === '1') {
        return ok({page: 1, total_pages: 1, results: [movie(30, {title: 'Filtered'})]});
    }
    if (query.get('sort_by') === 'first_air_date.desc') {
        return ok({page: 1, total_pages: 1, results: [movie(31, {title: 'Newest show'})]});
    }
    const page = Number(query.get('page'));
    const results = page === 1
        ? [movie(10, {overview: 'o'.repeat(200)}), movie(11), movie(12, {title: '<b>Bold</b>'})]
        : [movie(20)];
    return ok({page, total_pages: 2, results});
};

const arr = (service: string, method: string, path: string, body: string): Answer => {
    if (path === '/api/v3/release' && method === 'GET') return ok(releases);
    if (path === '/api/v3/release') {
        return body.includes('refused') ? {status: 409, body: 'Release is gone'} : ok({});
    }
    if (path === '/api/v3/health') return ok([{type: 'warning', message: `made up by ${service}`}]);
    if (path === '/api/v3/command') return ok({id: 1});
    return undefined;
};

const seerr = (method: string, path: string, body: string): Answer => {
    if (path === '/api/v1/media') return ok({results: [{tmdbId: 11, status: 5}, {tmdbId: 12, status: 4}]});
    if (path === '/api/v1/movie/10') return ok({overview: 'The "whole" story'});
    if (path === '/api/v1/movie/10/ratingscombined') {
        return ok({rt: {criticsScore: 91, criticsRating: 'Fresh'}, imdb: {criticsScore: 8}});
    }
    if (path === '/api/v1/movie/11/ratingscombined') return {status: 404, body: 'No ratings here'};
    if (path === '/api/v1/movie/12/ratingscombined') return {status: 500, body: 'broken'};
    if (path === '/api/v1/search') return ok({results: [{id: 70, mediaType: 'tv'}]});
    if (path === '/api/v1/tv/70') return ok({externalIds: {tvdbId: 700}});
    if (path === '/api/v1/request' && method === 'POST') {
        return body.includes('"mediaId":12') ? {status: 403, body: 'Quota used up'} : ok({id: 1});
    }
    return undefined;
};

const answer = (req: IncomingMessage, body: string): Answer => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    if (url.pathname === '/calls') return ok(calls);
    if (url.pathname === '/callback') return ok('signed in');
    const [, service, rest = ''] = /^\/(\w+)(.*)$/.exec(url.pathname) ?? [];
    const key = req.headers['x-api-key'];
    calls.push({method, path: url.pathname + url.search, key: typeof key === 'string' ? key : '', body});
    switch (service) {
        case 'sonarr':
        case 'radarr': return key === `${service}-key` ? arr(service, method, rest, body) : undefined;
        case 'seerr': return key === 'seerr-key' ? seerr(method, rest, body) : undefined;
        case 'qbt': return rest === '/api/v2/torrents/info' ? ok([{name: 'made up'}]) : undefined;
        case 'tmdb': return tmdb(rest, url.searchParams);
        case 'anilist': return anilist(body);
        default: return undefined;
    }
};

createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
        const {status, body} = answer(req, Buffer.concat(chunks).toString())
            ?? {status: 404, body: `no stand-in for ${req.method} ${req.url}`};
        res.writeHead(status, {'Content-Type': 'application/json'});
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
}).listen(4000, '127.0.0.1');
