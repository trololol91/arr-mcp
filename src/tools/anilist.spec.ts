import {describe, expect, it, vi} from 'vitest';

import {currentSeason} from '../services/anilist.js';
import {fakeFetch, status} from '../testing/fetch.js';
import type {Call} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {ANILIST_PAGE_TYPES, anilistTools} from './anilist.js';

const run = runner(anilistTools);
const full = {
    id: 1, idMal: 2, title: {romaji: 'Ro', english: 'En'}, episodes: 12, season: 'FALL', seasonYear: 2020,
    status: 'FINISHED', genres: ['A', 'B', 'C', 'D'], averageScore: 80, description: 'd',
    studios: {nodes: [{name: 'St'}]}, coverImage: {large: 'https://img.test/1.jpg'}
};
const bare = {id: 3, title: {romaji: 'Only'}};
const answer = (media: unknown[]): Record<string, unknown> => ({
    'POST /': {data: {Page: {pageInfo: {hasNextPage: true}, media}}}
});
const variables = (calls: Call[]): unknown => (calls[0]?.body as {variables: unknown}).variables;

describe('lists', () => {
    it.each([
        ['trending', 'TRENDING_DESC'], ['popular', 'POPULARITY_DESC'], ['seasonal', 'POPULARITY_DESC']
    ])('%s sorts by %s, 50 at most', async (type, sort) => {
        const calls = fakeFetch(answer([full, bare]));
        const list = await run('anilist_discover', {type, perPage: 99});
        expect(variables(calls)).toMatchObject({page: 1, perPage: 50, sort: [sort]});
        expect(list).toMatchObject([
            {anilistId: 1, title: {romaji: 'Ro', english: 'En'}, season: 'FALL 2020', studio: 'St', img: 'https://img.test/1.jpg'},
            {anilistId: 3, title: {romaji: 'Only', english: null}, episodes: null, season: null, studio: null, img: null}
        ]);
    });

    it('seasonal takes a season and a year, the current ones by default', async () => {
        vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-04-15T12:00:00Z')});
        const calls = fakeFetch(answer([]));
        await run('anilist_discover', {type: 'seasonal'});
        await run('anilist_discover', {type: 'seasonal', season: 'FALL', year: 2019, page: 2});
        await run('anilist_discover', {type: 'popular'});
        vi.useRealTimers();
        const sort = ['POPULARITY_DESC'];
        expect(calls.map((c) => (c.body as {variables: unknown}).variables)).toEqual([
            {season: 'SPRING', year: 2026, page: 1, perPage: 20, sort},
            {season: 'FALL', year: 2019, page: 2, perPage: 20, sort},
            {page: 1, perPage: 20, sort}
        ]);
        // AniList ignores variables that the query doesn't use, so the query has to filter on them.
        const filters = calls.map((c) =>
            (c.body as {query: string}).query.includes('season: $season, seasonYear: $year'));
        expect(filters).toEqual([true, true, false]);
    });

    it('refuses an unknown type, and a season or year for the other lists', async () => {
        const calls = fakeFetch(answer([]));
        for (const type of ['search', 'constructor', undefined]) {
            await expect(run('anilist_discover', {type, year: 2019}))
                .rejects.toThrow(`Unknown type: "${type}". Valid: trending, popular, seasonal`);
        }
        for (const type of ['trending', 'popular']) {
            for (const [name, value] of [['season', 'FALL'], ['year', 2019]] as const) {
                await expect(run('anilist_discover', {type, [name]: value}))
                    .rejects.toThrow(`${name} works only with type "seasonal", not "${type}"`);
            }
        }
        expect(calls).toEqual([]);
    });

    it('search adds the recommendations', async () => {
        const nodes = [{mediaRecommendation: bare}, {mediaRecommendation: null}];
        const calls = fakeFetch(answer([{...full, recommendations: {nodes}}, bare]));
        const list = await run('anilist_search', {query: 'x'}) as {recommendations: unknown[]}[];
        expect(variables(calls)).toEqual({search: 'x', page: 1, perPage: 10});
        expect(list.map((m) => m.recommendations.length)).toEqual([1, 0]);
    });
});

describe('anilist_ui_page', () => {
    const needed = (type: string): object => type === 'search' ? {query: 'x'} : {};

    it.each([
        ['query', 'x', 'search'], ['season', 'FALL', 'seasonal'], ['year', 2020, 'seasonal']
    ])('%s is refused for every type that has no use for it', async (option, value, only) => {
        const calls = fakeFetch(answer([]));
        for (const type of ANILIST_PAGE_TYPES.filter((t) => t !== only)) {
            await expect(run('anilist_ui_page', {type, page: 1, ...needed(type), [option]: value}))
                .rejects.toThrow(`${option} works only with type "${only}", not "${type}"`);
        }
        expect(calls).toEqual([]);
    });

    it.each(['trending', 'popular', 'seasonal', 'search'])('%s gives short items', async (type) => {
        fakeFetch(answer([full]));
        await expect(run('anilist_ui_page', {type, page: 2, ...needed(type), sort: 'title'})).resolves.toMatchObject({
            type, page: 2, hasNextPage: true, items: [{id: 1, ro: 'Ro', en: 'En', ep: 12, sc: 80, ss: 'FALL 2020', ge: ['A', 'B', 'C'], su: 'St'}]
        });
    });

    it.each([
        ['trending', 'TRENDING_DESC'], ['popular', 'POPULARITY_DESC'], ['seasonal', 'SCORE_DESC'], ['search', 'SCORE_DESC']
    ])('%s is sorted by %s until another order is picked', async (type, sort) => {
        const calls = fakeFetch(answer([]));
        await run('anilist_ui_page', {type, page: 2, ...needed(type)});
        await run('anilist_ui_page', {type, page: 2, ...needed(type), sort: 'default'});
        await run('anilist_ui_page', {type, page: 2, ...needed(type), sort: 'score-asc'});
        if (type === 'search') expect(variables(calls)).toMatchObject({search: 'x', page: 2});
        const sorts = calls.map((c) => (c.body as {variables: {sort: string[]}}).variables.sort);
        expect(sorts).toEqual([[sort], [sort], ['SCORE']]);
    });

    it('passes the season and the sort order on', async () => {
        const calls = fakeFetch(answer([]));
        await run('anilist_ui_page', {type: 'seasonal', page: 1, season: 'SPRING', year: 2019, sort: 'ep-desc'});
        expect(variables(calls)).toEqual({season: 'SPRING', year: 2019, page: 1, perPage: 10, sort: ['EPISODES_DESC']});
    });

    it('refuses a search without a query and an unknown type', async () => {
        await expect(run('anilist_ui_page', {type: 'search', page: 1})).rejects.toThrow('query is required');
        await expect(run('anilist_ui_page', {type: 'x', page: 1, query: 'x'})).rejects.toThrow('Unknown AniList UI type: x');
    });
});

it('removes markup from a description', async () => {
    const calls = fakeFetch({'POST /': {data: {Media: {description: 'a<br><i>b</i>'}}}});
    await expect(run('anilist_get_description', {id: 1})).resolves.toBe('ab');
    expect(variables(calls)).toEqual({id: 1});
    fakeFetch({'POST /': {data: {Media: {description: null}}}});
    await expect(run('anilist_get_description', {id: 1})).resolves.toBe('');
});

it('reports errors from AniList, also those in a 200 answer', async () => {
    fakeFetch({'POST /': status(429, 'slow down')});
    await expect(run('anilist_discover', {type: 'trending'})).rejects.toThrow('AniList API error 429: slow down');
    fakeFetch({'POST /': {data: null, errors: [{message: 'a'}, {message: 'b'}]}});
    await expect(run('anilist_discover', {type: 'trending'})).rejects.toThrow('a; b');
});

it.each([['01', 'WINTER'], ['04', 'SPRING'], ['09', 'SUMMER'], ['10', 'FALL']])('month %s is %s', (month, season) => {
    vi.useFakeTimers({toFake: ['Date'], now: new Date(`2026-${month}-15T12:00:00Z`)});
    expect(currentSeason()).toEqual({season, year: 2026});
    vi.useRealTimers();
});
