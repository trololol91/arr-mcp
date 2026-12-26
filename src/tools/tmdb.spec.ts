import {beforeEach, describe, expect, it, vi} from 'vitest';

import {fakeFetch, status} from '../testing/fetch.js';
import type {Call} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';

type Run = ReturnType<typeof runner>;
let run: Run;

// A fresh module for each test: genres and providers are cached for a day.
beforeEach(async () => {
    vi.resetModules();
    run = runner((await import('./tmdb.js')).tmdbTools);
});

const lists = {
    'GET /3/genre/movie/list': {genres: [{id: 1, name: 'Action'}, {id: 2, name: 'Drama'}]},
    'GET /3/genre/tv/list': {genres: [{id: 3, name: 'Comedy'}]},
    'GET /3/watch/providers/movie': {results: [{provider_id: 8, provider_name: 'Netflix'}]},
    'GET /api/v1/media': {results: [{tmdbId: 5, status: 4}, {tmdbId: 6}, {}]}
};
const empty = {page: 1, total_pages: 1, results: []};
const query = (calls: Call[], path: string): Record<string, string> => {
    const call = calls.find((c) => c.path.startsWith(`/3${path}?`));
    return Object.fromEntries(new URLSearchParams(call?.path.split('?')[1]));
};

describe('tmdb_discover_movie', () => {
    it('turns every filter into a TMDB parameter', async () => {
        const calls = fakeFetch({...lists, 'GET /3/discover/movie': empty});
        await expect(run('tmdb_discover_movie', {
            genres: ['action', 'DRAMA'], genre_match: 'any', exclude_genres: ['Drama'],
            countries: ['US'], exclude_countries: ['JP', 'KR'], min_rating: 6, max_rating: 9,
            min_votes: 10, original_language: 'en', sort_by: 'vote_average.desc', year: 2020,
            year_gte: 2019, year_lte: 2021, runtime_gte: 80, runtime_lte: 120,
            certification: 'PG', watch_providers: ['netflix'], page: 2
        })).resolves.toEqual({page: 1, total_pages: 0, results: []});
        expect(query(calls, '/discover/movie')).toEqual({
            api_key: 'tmdb-key', page: '2', sort_by: 'vote_average.desc', 'vote_count.gte': '10',
            with_genres: '1|2', without_genres: '2', with_origin_country: 'US', without_origin_country: 'JP,KR',
            'vote_average.gte': '6', 'vote_average.lte': '9', with_original_language: 'en',
            primary_release_year: '2020', 'primary_release_date.gte': '2019-01-01', 'primary_release_date.lte': '2021-12-31',
            'with_runtime.gte': '80', 'with_runtime.lte': '120', certification: 'PG', certification_country: 'US',
            with_watch_providers: '8', watch_region: 'US'
        });
    });

    it('refuses an unknown genre or provider and lists the valid ones', async () => {
        const many = Array.from({length: 45}, (_, i) => (
            {provider_id: i, provider_name: `P${i}`}
        ));
        const calls = fakeFetch({...lists, 'GET /3/watch/providers/movie': {results: many}});
        const search = (args: object): Promise<unknown> => run('tmdb_discover_movie', {...args});
        await expect(search({genres: ['Action', 'Acton']})).rejects.toThrow('Unknown movie genre: "Acton". Valid: Action, Drama');
        await expect(search({exclude_genres: ['x']})).rejects.toThrow('Unknown movie genre: "x"');
        await expect(search({watch_providers: ['Netflx'], watch_region: 'CA'}))
            .rejects.toThrow(/^Unknown .* in CA: "Netflx"\. Valid: P0, .*, P39, and 5 more$/);
        expect(calls.some((c) => c.path.startsWith('/3/discover'))).toBe(false);
    });

    it('names the genres and asks for the list only once', async () => {
        const movie = {id: 5, title: 'M', genre_ids: [1, 99], overview: 'o'};
        const calls = fakeFetch({...lists, 'GET /3/discover/movie': {...empty, results: [movie]}});
        const first = await run('tmdb_discover_movie') as {results: unknown[]};
        await run('tmdb_discover_movie');
        expect(first.results[0]).toMatchObject({tmdbId: 5, title: 'M', release_date: null, genres: ['Action', '99']});
        expect(calls.filter((c) => c.path.startsWith('/3/genre'))).toHaveLength(1);
    });

    it('reports TMDB errors and a missing key', async () => {
        fakeFetch({'GET /3/discover/movie': status(401, 'bad key')});
        await expect(run('tmdb_discover_movie')).rejects.toThrow('TMDB GET /discover/movie → 401: bad key');
        vi.stubEnv('TMDB_API_KEY', '');
        await expect(run('tmdb_discover_movie')).rejects.toThrow('TMDB_API_KEY is not set');
    });
});

it('tmdb_discover_tv uses the air dates', async () => {
    const show = {id: 6, name: 'S', first_air_date: '2020-01-01', genre_ids: [3]};
    const calls = fakeFetch({...lists, 'GET /3/discover/tv': {...empty, results: [show]}});
    const answer = await run('tmdb_discover_tv', {genres: ['comedy'], year: 2020, year_gte: 2019, year_lte: 2021});
    expect(answer).toMatchObject({results: [{tmdbId: 6, title: 'S', genres: ['Comedy']}]});
    expect(query(calls, '/discover/tv')).toMatchObject({
        with_genres: '3', first_air_date_year: '2020', 'first_air_date.gte': '2019-01-01', 'first_air_date.lte': '2021-12-31'
    });
});

describe('tmdb_discover_page', () => {
    it.each([
        ['trending', '/trending/all/week'], ['trending_day', '/trending/all/day'],
        ['trending_movies', '/trending/movie/week'], ['trending_movies_day', '/trending/movie/day'],
        ['trending_tv', '/trending/tv/week'], ['trending_tv_day', '/trending/tv/day'],
        ['popular_movies', '/discover/movie'], ['popular_tv', '/discover/tv'],
        ['upcoming', '/discover/movie'], ['airing_tv', '/discover/tv'],
        ['top_rated_movies', '/movie/top_rated'], ['top_rated_tv', '/tv/top_rated']
    ])('%s asks %s', async (type, path) => {
        const results = [{id: 5, title: 'A', media_type: 'tv', release_date: '2020-05-01', poster_path: '/p.jpg', overview: 'o'}, {id: 6, name: 'B', media_type: 'movie'}, {id: 7}];
        fakeFetch({...lists, [`GET /3${path}`]: {page: 1, total_pages: 2, results}});
        const answer = await run('tmdb_discover_page', {type, page: 1}) as {items: {mt: string}[]};
        expect(answer).toMatchObject({type, totalPages: 2, items: [{mid: 5, ti: 'A', yr: 2020, st: 4}, {st: 1}, {st: null}]});
        const kinds = answer.items.slice(0, 2).map((i) => i.mt);
        const all = path.includes('/all/') ? ['t', 'm'] : path.includes('tv') ? ['t', 't'] : ['m', 'm'];
        expect(kinds).toEqual(all);
    });

    it.each([
        ['popular_movies', '/discover/movie', 'popularity.desc', '50'],
        ['popular_tv', '/discover/tv', 'popularity.desc', '50'],
        ['upcoming', '/discover/movie', 'primary_release_date.asc', '0'],
        ['airing_tv', '/discover/tv', 'popularity.desc', '0'],
        ['trending', '/trending/all/week'], ['trending_day', '/trending/all/day'],
        ['trending_movies', '/trending/movie/week'], ['trending_movies_day', '/trending/movie/day'],
        ['trending_tv', '/trending/tv/week'], ['trending_tv_day', '/trending/tv/day'],
        ['top_rated_movies', '/movie/top_rated'], ['top_rated_tv', '/tv/top_rated']
    ])('%s asks for its page, order and minimum of votes', async (type, path, sort?: string, votes?: string) => {
        const calls = fakeFetch({...lists, [`GET /3${path}`]: empty});
        const answer = await run('tmdb_discover_page', {type, page: 3}) as {sort?: string; media?: string};
        const asked = query(calls, path);
        expect([asked.page, asked.sort_by, asked['vote_count.gte']]).toEqual(['3', sort, votes]);
        // The page marks this order as active, and offers the orders of this kind of list.
        const media = path === '/discover/tv' ? 'tv' : 'movie';
        expect([answer.sort, answer.media]).toEqual(sort ? [sort, media] : [undefined, undefined]);
    });

    it('answers with the chosen order', async () => {
        const calls = fakeFetch({...lists, 'GET /3/discover/movie': empty});
        const args = {type: 'upcoming', page: 1, sort_by: 'popularity.desc', min_votes: 5};
        await expect(run('tmdb_discover_page', args)).resolves.toMatchObject({sort: 'popularity.desc'});
        expect(query(calls, '/discover/movie')).toMatchObject({sort_by: 'popularity.desc', 'vote_count.gte': '5'});
    });

    it('limits upcoming and airing to dates around today', async () => {
        vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z')});
        const calls = fakeFetch({...lists, 'GET /3/discover/movie': empty, 'GET /3/discover/tv': empty});
        await run('tmdb_discover_page', {type: 'upcoming', page: 1});
        await run('tmdb_discover_page', {type: 'airing_tv', page: 1});
        vi.useRealTimers();
        expect(query(calls, '/discover/movie')['primary_release_date.gte']).toBe('2026-06-15');
        expect(query(calls, '/discover/tv')).toMatchObject({'air_date.gte': '2026-06-08', 'air_date.lte': '2026-06-29'});
    });

    it.each([
        'trending', 'trending_day', 'trending_movies', 'trending_movies_day', 'trending_tv', 'trending_tv_day',
        'top_rated_movies', 'top_rated_tv'
    ])('%s refuses filters', async (type) => {
        const calls = fakeFetch(lists);
        await expect(run('tmdb_discover_page', {type, page: 1, genres: ['Action'], sort_by: 'popularity.desc'})).rejects.toThrow(
            `Type "${type}" has no filters, got genres, sort_by. Types with filters: popular_movies, popular_tv, upcoming, airing_tv`
        );
        expect(calls).toEqual([]);
    });

    it('takes a content rating for movies only', async () => {
        const rating = {page: 1, certification: 'PG', certification_country: 'CA'};
        const calls = fakeFetch({...lists, 'GET /3/discover/movie': empty, 'GET /3/discover/tv': empty});
        for (const type of ['popular_tv', 'airing_tv']) {
            await expect(run('tmdb_discover_page', {type, ...rating})).rejects.toThrow(
                `Type "${type}" can't use certification, certification_country. Types that can: popular_movies, upcoming`
            );
        }
        expect(calls).toEqual([]);
        await run('tmdb_discover_page', {type: 'upcoming', ...rating});
        expect(query(calls, '/discover/movie')).toMatchObject({certification: 'PG', certification_country: 'CA'});
    });

    it('works without Seerr, and refuses an unknown type', async () => {
        fakeFetch({'GET /3/tv/top_rated': {...empty, results: [{id: 5}]}, 'GET /api/v1/media': status(500, 'down')});
        await expect(run('tmdb_discover_page', {type: 'top_rated_tv', page: 1})).resolves.toMatchObject({items: [{st: null}]});
        await expect(run('tmdb_discover_page', {type: 'x', page: 1})).rejects.toThrow('Unknown discover type: x');
    });
});
