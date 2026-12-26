import {describe, expect, it} from 'vitest';

import {fakeFetch, writes} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {radarrTools} from './radarr.js';
import {sonarrTools} from './sonarr.js';

const run = runner([...sonarrTools, ...radarrTools]);
const setup = {
    'GET /api/v3/tag': [{id: 1, label: 'Local'}, {id: 2, label: 'other'}],
    'GET /api/v3/qualityprofile': [{id: 4}, {id: 5}],
    'GET /api/v3/rootfolder': [{path: '/tv'}]
};
const seasons = [0, 1, 2, 3].map((seasonNumber) => ({seasonNumber, monitored: seasonNumber === 2}));
const series = {id: 9, monitored: true, seasons};

describe('sonarr_get_episode', () => {
    it('finds the episode or says which one is missing', async () => {
        fakeFetch({'GET /api/v3/episode?seriesId=9&seasonNumber=1': [{id: 7, episodeNumber: 2}]});
        await expect(run('sonarr_get_episode', {seriesId: 9, season: 1, episode: 2})).resolves.toEqual({id: 7, episodeNumber: 2});
        await expect(run('sonarr_get_episode', {seriesId: 9, season: 1, episode: 3})).rejects.toThrow('S01E03 not found');
    });
});

describe('adding', () => {
    it('adds a series with the first profile and folder', async () => {
        const calls = fakeFetch({...setup, 'POST /api/v3/series': {id: 9}});
        await run('sonarr_add_series', {tvdbId: 3, title: 'T', tags: ['local']});
        expect(writes(calls)[0]?.body).toMatchObject({
            tvdbId: 3, qualityProfileId: 4, rootFolderPath: '/tv', tags: [1],
            addOptions: {searchForMissingEpisodes: true, monitor: 'all'}
        });
    });

    it('monitors only the seasons asked for', async () => {
        const calls = fakeFetch({...setup, 'GET /api/v3/series/lookup?term=tvdb:3': [{seasons}], 'POST /api/v3/series': {}});
        await run('sonarr_add_series', {tvdbId: 3, title: 'T', tags: [], seasons: [1, 3], qualityProfileId: 8, rootFolderPath: '/x'});
        const body = writes(calls)[0]?.body as typeof series;
        expect(body.seasons.map((s) => s.monitored)).toEqual([false, true, false, true]);
        expect(body).toMatchObject({qualityProfileId: 8, rootFolderPath: '/x', addOptions: {monitor: 'none'}});
    });

    it.each([
        ['all', 'all'],
        ['future', 'future'],
        ['missing', 'missing'],
        ['existing', 'existing'],
        ['first', 'firstSeason'],
        ['latest', 'latestSeason'],
        ['none', 'none']
    ])('sends the monitor preset %s to Sonarr as %s', async (monitor, sent) => {
        const calls = fakeFetch({...setup, 'POST /api/v3/series': {}});
        await run('sonarr_add_series', {tvdbId: 3, title: 'T', tags: [], monitor});
        expect(writes(calls)[0]?.body).toMatchObject({addOptions: {monitor: sent}});
    });

    it.each([['nonee', {}], ['None', {}], ['', {}], ['nonee', {seasons: [1]}]])('refuses the unknown monitor value %j before any request, with %j', async (monitor, more) => {
        const calls = fakeFetch({...setup, 'GET /api/v3/series/lookup': [{seasons}], 'POST /api/v3/series': {}});
        await expect(run('sonarr_add_series', {tvdbId: 3, title: 'T', tags: [], monitor, ...more})).rejects.toThrow(
            `monitor must be one of all, future, missing, existing, first, latest, none, got ${JSON.stringify(monitor)}`
        );
        expect(calls).toEqual([]);
    });

    it('adds a movie, with or without a search', async () => {
        const calls = fakeFetch({...setup, 'POST /api/v3/movie': {}});
        await run('radarr_add_movie', {tmdbId: 3, title: 'M', tags: ['OTHER'], searchOnAdd: false});
        expect(writes(calls)[0]?.body).toMatchObject({
            tmdbId: 3, tags: [2], rootFolderPath: '/tv', addOptions: {searchForMovie: false}
        });
    });

    it.each(['sonarr_add_series', 'radarr_add_movie'])('%s adds nothing when something is missing', async (tool) => {
        const args = {title: 'T', tags: ['nope']};
        const calls = fakeFetch(setup);
        await expect(run(tool, args)).rejects.toThrow('tag: "nope". Available: Local, other');
        fakeFetch({...setup, 'GET /api/v3/qualityprofile': []});
        await expect(run(tool, args)).rejects.toThrow('No quality profiles');
        fakeFetch({...setup, 'GET /api/v3/rootfolder': []});
        await expect(run(tool, args)).rejects.toThrow('No root folders');
        expect(writes(calls)).toEqual([]);
    });
});

describe('updating', () => {
    it.each([['sonarr_update_series', 'seriesId', 'series'], ['radarr_update_movie', 'movieId', 'movie']])('%s changes only what was given', async (tool, id, path) => {
        const routes = {...setup, [`GET /api/v3/${path}/9`]: {id: 9, monitored: true, path: '/old', tags: [2]}, [`PUT /api/v3/${path}/9`]: {}};
        const calls = fakeFetch(routes);
        await run(tool, {[id]: 9, monitored: false});
        await run(tool, {[id]: 9, tags: ['local'], path: '/new', qualityProfileId: 5, minimumAvailability: 'released'});
        const [first, second] = writes(calls);
        expect(first?.body).toEqual({id: 9, monitored: false, path: '/old', tags: [2]});
        expect(second?.body).toMatchObject({monitored: true, path: '/new', tags: [1], qualityProfileId: 5});
        await expect(run(tool, {[id]: 9, tags: ['nope']})).rejects.toThrow('Unknown');
        expect(writes(calls)).toHaveLength(2);
    });
});

interface Monitoring {monitored: boolean; seasons: boolean[]}

describe('sonarr_remove_series', () => {
    const put = async (args: Record<string, unknown>): Promise<Monitoring> => {
        const calls = fakeFetch({'GET /api/v3/series/9': series, 'PUT /api/v3/series/9': {}});
        await run('sonarr_remove_series', {seriesId: 9, ...args});
        expect(writes(calls).map((c) => c.method)).toEqual(['PUT']);   // nothing is deleted
        const body = writes(calls)[0]?.body as typeof series;
        return {monitored: body.monitored, seasons: body.seasons.map((s) => s.monitored)};
    };

    it.each([
        ['all', true, [true, true, true, true]],
        ['none', false, [false, false, false, false]],
        ['first', true, [false, true, false, false]],
        ['latest', true, [false, false, false, true]]
    ])('preset %s changes monitoring and deletes nothing', async (monitor, monitored, wanted) => {
        await expect(put({monitor})).resolves.toEqual({monitored, seasons: wanted});
    });

    it('changes one season', async () => {
        await expect(put({monitor: 'none', seasonNumber: 2})).resolves.toEqual({monitored: true, seasons: [false, false, false, false]});
        await expect(put({monitor: 'all', seasonNumber: 1})).resolves.toEqual({monitored: true, seasons: [false, true, true, false]});
        await expect(put({monitor: 'all', seasonNumber: 0})).resolves.toEqual({monitored: true, seasons: [true, false, true, false]});
    });

    it.each([
        ['all', 4, seasons, 'has no season 4, only 0, 1, 2, 3'],
        ['none', 0, seasons.slice(1), 'has no season 0, only 1, 2, 3'],
        ['none', 1, [], 'has no season 1, and no other seasons']
    ])('refuses monitor %s for the unknown season %i and saves nothing', async (monitor, seasonNumber, has, message) => {
        const calls = fakeFetch({'GET /api/v3/series/9': {...series, seasons: has}, 'PUT /api/v3/series/9': {}});
        await expect(run('sonarr_remove_series', {seriesId: 9, monitor, seasonNumber})).rejects.toThrow(message);
        expect(writes(calls)).toEqual([]);
    });

    it('deletes the files of one season only', async () => {
        // Like Sonarr: the files of all seasons, whatever else the query says.
        const list = 'GET /api/v3/episodefile';
        const others = [[3, 0], [4, 1], [7, 3]].map(([id, seasonNumber]) => ({id, seasonNumber}));
        const files = [...others, {id: 5, seasonNumber: 2}, {id: 6, seasonNumber: 2}];
        const calls = fakeFetch({[list]: files, 'DELETE /api/v3/episodefile/bulk': null});
        await expect(run('sonarr_remove_series', {seriesId: 9, seasonNumber: 2})).resolves.toEqual({message: 'Deleted 2 file(s) for season 2'});
        expect(writes(calls).map((c) => c.body)).toEqual([{episodeFileIds: [5, 6]}]);
        await run('sonarr_remove_series', {seriesId: 9, seasonNumber: 0});
        expect(writes(calls)[1]?.body).toEqual({episodeFileIds: [3]});
        const none = fakeFetch({[list]: others});
        await expect(run('sonarr_remove_series', {seriesId: 9, seasonNumber: 2})).resolves.toEqual({message: 'No files found for that season'});
        expect(writes(none)).toEqual([]);
    });

    it('says that the files of a season are kept with deleteFiles false', async () => {
        const calls = fakeFetch({'GET /api/v3/episodefile': [{id: 4, seasonNumber: 1}, {id: 5, seasonNumber: 2}]});
        await expect(run('sonarr_remove_series', {seriesId: 9, seasonNumber: 2, deleteFiles: false})).resolves.toEqual({
            message: 'Nothing deleted: deleteFiles is false, so the 1 file(s) for season 2 are kept'
        });
        expect(writes(calls)).toEqual([]);
    });

    it.each(['future', 'missing', 'existing', 'nonee', 'None', '', null])('refuses the monitor value %j before any request', async (monitor) => {
        const calls = fakeFetch({'GET /api/v3/series/9': series, 'PUT /api/v3/series/9': {}});
        const message = `monitor must be one of all, first, latest, none, got ${JSON.stringify(monitor)}`;
        await expect(run('sonarr_remove_series', {seriesId: 9, monitor})).rejects.toThrow(message);
        expect(calls).toEqual([]);
    });

    it.each(['future', 'missing', 'existing', 'first', 'latest', 'nonee', '', null])('refuses the monitor value %j for one season before any request', async (monitor) => {
        const calls = fakeFetch({'GET /api/v3/series/9': series, 'PUT /api/v3/series/9': {}});
        const message = `with a seasonNumber, monitor must be one of all, none, got ${JSON.stringify(monitor)}`;
        await expect(run('sonarr_remove_series', {seriesId: 9, monitor, seasonNumber: 2})).rejects.toThrow(message);
        await expect(run('sonarr_remove_series', {seriesId: 9, monitor, seasonNumber: 0})).rejects.toThrow(message);
        expect(calls).toEqual([]);
    });

    it('describes only the monitor values that it accepts', () => {
        const tool = sonarrTools.find((t) => t.name === 'sonarr_remove_series');
        const descriptions = JSON.stringify([tool?.description, tool?.inputSchema]);
        expect(descriptions).not.toMatch(/future|missing|existing/);
        expect(descriptions).toContain('With seasonNumber only all or none');
        expect(descriptions).toContain('only when the series itself is monitored');
    });

    it.each([[{}, false], [{deleteFiles: false}, false], [{deleteFiles: true}, true]])('removes the whole series with removeSeries and %j', async (more, deleted) => {
        const calls = fakeFetch({'DELETE /api/v3/series/9': null});
        await run('sonarr_remove_series', {seriesId: 9, removeSeries: true, ...more});
        expect(calls.map((c) => c.path)).toEqual([`/api/v3/series/9?deleteFiles=${deleted}&addImportListExclusion=false`]);
    });

    it.each([{}, {removeSeries: false}, {deleteFiles: true}, {deleteFiles: false}])('refuses a call that does not say what to do before any request, with %j', async (more) => {
        const calls = fakeFetch({'DELETE /api/v3/series/9': null});
        await expect(run('sonarr_remove_series', {seriesId: 9, ...more})).rejects.toThrow(
            /monitor .*seasonNumber .*removeSeries=true .*deleteFiles=true/
        );
        expect(calls).toEqual([]);
    });

    it.each([{monitor: 'none'}, {monitor: 'nonee'}, {seasonNumber: 0}, {monitor: 'none', seasonNumber: 2}])('refuses removeSeries with %j before any request', async (more) => {
        const calls = fakeFetch({});
        await expect(run('sonarr_remove_series', {seriesId: 9, removeSeries: true, ...more})).rejects.toThrow(
            'can\'t be used with monitor or seasonNumber'
        );
        expect(calls).toEqual([]);
    });

    it('describes how to remove the whole series and its files', () => {
        const tool = sonarrTools.find((t) => t.name === 'sonarr_remove_series');
        expect(tool?.description).toContain('provide removeSeries=true');
        expect(tool?.description).toContain('deleted only with deleteFiles=true');
    });
});
