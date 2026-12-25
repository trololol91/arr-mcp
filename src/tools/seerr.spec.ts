import {describe, expect, it} from 'vitest';

import {fakeFetch, status, writes} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {serrTools} from './seerr.js';

const run = runner(serrTools);
const open = {
    'GET /api/v1/settings/main': {},
    'GET /api/v1/blocklist': {results: []}
};
const page = {
    page: 1,
    totalPages: 3,
    results: [
        {id: 1, mediaType: 'movie', title: 'Kept', releaseDate: '2020-05-01', posterPath: '/p.jpg', overview: 'o'.repeat(200), originalLanguage: 'en', mediaInfo: {status: 5}},
        {id: 2, mediaType: 'movie', title: 'Blocked id'},
        {id: 3, mediaType: 'tv', name: 'Blocked language', originalLanguage: 'xx'},
        {id: 4, mediaType: 'tv', name: 'Blocked country', originCountry: ['US', 'YY']},
        {id: 5, mediaType: 'tv', name: 'Kept too', firstAirDate: '2021-05-01', originCountry: ['US']}
    ]
};

describe('discovery', () => {
    it.each([
        ['seerr_trending', '/discover/trending'],
        ['seerr_popular_movies', '/discover/movies'],
        ['seerr_upcoming_movies', '/discover/movies/upcoming'],
        ['seerr_popular_tv', '/discover/tv']
    ])('%s leaves out everything on the Seerr blocklist', async (tool, path) => {
        fakeFetch({
            [`GET /api/v1${path}?page=1`]: page,
            'GET /api/v1/settings/main': {blocklistLanguage: 'xx, zz', blocklistRegion: 'YY'},
            'GET /api/v1/blocklist': {results: [{tmdbId: 2}]}
        });
        const {results} = await run(tool) as {results: {id: number}[]};
        expect(results.map((r) => r.id)).toEqual([1, 5]);
    });

    it('trims a page for the UI', async () => {
        fakeFetch({...open, 'GET /api/v1/discover/tv?page=2': {...page, results: [page.results[0], page.results[4]]}});
        await expect(run('seerr_discover_page', {type: 'popular_tv', page: 2})).resolves.toEqual({
            type: 'popular_tv',
            page: 1,
            totalPages: 3,
            items: [
                {mid: 1, mt: 'm', ti: 'Kept', yr: 2020, po: 'https://image.tmdb.org/t/p/w342/p.jpg', ov: 'o'.repeat(150), st: 5},
                {mid: 5, mt: 't', ti: 'Kept too', yr: 2021, po: null, ov: null, st: null}
            ]
        });
        await expect(run('seerr_discover_page', {type: 'x', page: 1})).rejects.toThrow('Unknown discover type: x');
    });
});

describe('details', () => {
    it('gives the overview, or an empty text', async () => {
        fakeFetch({'GET /api/v1/movie/1': {overview: 'about'}, 'GET /api/v1/tv/1': {}});
        await expect(run('seerr_get_overview', {tmdbId: 1, mediaType: 'movie'})).resolves.toBe('about');
        await expect(run('seerr_get_overview', {tmdbId: 1, mediaType: 'tv'})).resolves.toBe('');
    });

    it('treats missing ratings as none, and other errors as errors', async () => {
        fakeFetch({
            'GET /api/v1/movie/1/ratingscombined': {rt: 1},
            'GET /api/v1/tv/1/ratings': status(404, 'none'),
            'GET /api/v1/tv/2/ratings': status(500, 'broken')
        });
        await expect(run('seerr_get_ratings', {tmdbId: 1, mediaType: 'movie'})).resolves.toEqual({rt: 1});
        await expect(run('seerr_get_ratings', {tmdbId: 1, mediaType: 'tv'})).resolves.toEqual({});
        await expect(run('seerr_get_ratings', {tmdbId: 2, mediaType: 'tv'})).rejects.toThrow('500');
    });

    it('counts only the status 404 as no ratings, not a 404 in the path or the answer', async () => {
        fakeFetch({
            'GET /api/v1/movie/14043/ratingscombined': status(500, 'broken'),
            'GET /api/v1/tv/14043/ratings': status(500, 'broken'),
            'GET /api/v1/tv/2/ratings': status(500, 'upstream said 404')
        });
        await expect(run('seerr_get_ratings', {tmdbId: 14043, mediaType: 'movie'})).rejects.toThrow('→ 500: broken');
        await expect(run('seerr_get_ratings', {tmdbId: 14043, mediaType: 'tv'})).rejects.toThrow('→ 500: broken');
        await expect(run('seerr_get_ratings', {tmdbId: 2, mediaType: 'tv'})).rejects.toThrow('→ 500: upstream said 404');
    });
});

describe('mediaType', () => {
    it.each([
        'seerr_get_overview', 'seerr_get_ratings', 'seerr_request_by_tmdb'
    ])('%s refuses anything but movie and tv before any request', async (tool) => {
        const calls = fakeFetch({
            'GET /api/v1/tv/603': {externalIds: {tvdbId: 70}},
            'GET /api/v1/tv/603/ratings': {},
            'POST /api/v1/request': {id: 1}
        });
        for (const mediaType of ['Movie', 'TV', 'show', '', undefined]) {
            await expect(run(tool, {tmdbId: 603, mediaType})).rejects.toThrow('mediaType must be "movie" or "tv"');
        }
        expect(calls).toEqual([]);
    });
});

describe('requests that look something up first', () => {
    it('finds the TVDB id of a show, and requests nothing without it', async () => {
        const calls = fakeFetch({
            'GET /api/v1/tv/7': {externalIds: {tvdbId: 70}},
            'GET /api/v1/tv/8': {},
            'POST /api/v1/request': {id: 1}
        });
        await run('seerr_request_by_tmdb', {tmdbId: 7, mediaType: 'tv'});
        await expect(run('seerr_request_by_tmdb', {tmdbId: 8, mediaType: 'tv'})).rejects.toThrow('TVDB id');
        expect(writes(calls).map((c) => c.body)).toEqual([{mediaType: 'tv', mediaId: 7, tvdbId: 70, seasons: 'all'}]);
    });

    it('tries the second title when the first has no show', async () => {
        const calls = fakeFetch({
            'GET /api/v1/search?query=Romaji&page=1': {results: [{id: 1, mediaType: 'movie'}]},
            'GET /api/v1/search?query=English&page=1': {results: [{id: 7, mediaType: 'tv'}]},
            'GET /api/v1/tv/7': {externalIds: {tvdbId: 70}},
            'POST /api/v1/request': {id: 1}
        });
        await run('seerr_request_by_title', {title: 'Romaji', altTitle: 'English'});
        expect(writes(calls)[0]?.body).toMatchObject({mediaId: 7, tvdbId: 70});
        await expect(run('seerr_request_by_title', {title: 'Romaji'})).rejects.toThrow('"Romaji" not found');
        expect(writes(calls)).toHaveLength(1);
    });
});
