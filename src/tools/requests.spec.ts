import {describe, expect, it} from 'vitest';

import {fakeFetch} from '../testing/fetch.js';
import {runner} from '../testing/tools.js';
import {qbtTools} from './qbittorrent.js';
import {radarrTools} from './radarr.js';
import {serrTools} from './seerr.js';
import {sonarrTools} from './sonarr.js';

const run = runner([...sonarrTools, ...radarrTools, ...serrTools, ...qbtTools]);
const queue = 'removeFromClient=true&blocklist=false&skipRedownload=false';
const block = {enabled: true, required: [], ignored: ['BAD'], indexerId: 0, tags: []};

// Tools that make exactly one request: which one, and with what body.
const cases: [string, Record<string, unknown>, string, unknown?][] = [
    ['sonarr_find_series', {term: 'a & b'}, 'GET /api/v3/series/lookup?term=a%20%26%20b'],
    ['sonarr_get_episode_history', {episodeId: 1}, 'GET /api/v3/history?episodeId=1&pageSize=20'],
    ['sonarr_delete_episode_file', {episodeFileId: 1}, 'DELETE /api/v3/episodefile/1'],
    ['sonarr_search_episode', {episodeId: 1}, 'POST /api/v3/command', {name: 'EpisodeSearch', episodeIds: [1]}],
    ['sonarr_blocklist_release', {historyId: 1}, 'POST /api/v3/history/failed/1', {}],
    ['sonarr_get_release_profiles', {}, 'GET /api/v3/releaseprofile'],
    ['sonarr_add_release_profile', {ignored: 'BAD'}, 'POST /api/v3/releaseprofile', block],
    ['sonarr_delete_release_profile', {profileId: 1}, 'DELETE /api/v3/releaseprofile/1'],
    ['sonarr_get_queue', {}, 'GET /api/v3/queue?pageSize=50'],
    ['sonarr_get_missing', {}, 'GET /api/v3/wanted/missing?pageSize=20&sortKey=airDateUtc&sortDir=desc'],
    ['sonarr_get_health', {}, 'GET /api/v3/health'],
    ['sonarr_get_disk_space', {}, 'GET /api/v3/diskspace'],
    ['sonarr_refresh_series', {}, 'POST /api/v3/command', {name: 'RefreshSeries'}],
    ['sonarr_refresh_series', {seriesId: 3}, 'POST /api/v3/command', {name: 'RefreshSeries', seriesId: 3}],
    ['sonarr_get_series', {seriesId: 3}, 'GET /api/v3/series/3'],
    ['sonarr_get_tags', {}, 'GET /api/v3/tag'],
    ['sonarr_remove_from_queue', {queueId: 1}, `DELETE /api/v3/queue/1?${queue}`],
    ['sonarr_grab_release', {guid: 'g', indexerId: 2}, 'POST /api/v3/release', {guid: 'g', indexerId: 2}],
    ['radarr_find_movie', {term: 'x y'}, 'GET /api/v3/movie/lookup?term=x%20y'],
    ['radarr_get_movie_history', {movieId: 1}, 'GET /api/v3/history?movieId=1&pageSize=20'],
    ['radarr_delete_movie_file', {movieFileId: 1}, 'DELETE /api/v3/moviefile/1'],
    ['radarr_search_movie', {movieId: 1}, 'POST /api/v3/command', {name: 'MoviesSearch', movieIds: [1]}],
    ['radarr_blocklist_release', {historyId: 1}, 'POST /api/v3/history/failed/1', {}],
    ['radarr_get_release_profiles', {}, 'GET /api/v3/releaseprofile'],
    ['radarr_add_release_profile', {ignored: 'BAD'}, 'POST /api/v3/releaseprofile', block],
    ['radarr_delete_release_profile', {profileId: 1}, 'DELETE /api/v3/releaseprofile/1'],
    ['radarr_get_queue', {}, 'GET /api/v3/queue?pageSize=50'],
    ['radarr_get_missing', {pageSize: 5}, 'GET /api/v3/wanted/missing?pageSize=5&sortKey=inCinemas&sortDir=desc'],
    ['radarr_get_health', {}, 'GET /api/v3/health'],
    ['radarr_get_disk_space', {}, 'GET /api/v3/diskspace'],
    ['radarr_get_movie', {movieId: 1}, 'GET /api/v3/movie/1'],
    ['radarr_get_tags', {}, 'GET /api/v3/tag'],
    ['radarr_remove_movie', {movieId: 1}, 'DELETE /api/v3/movie/1?deleteFiles=true&addImportExclusion=false'],
    ['radarr_remove_movie', {movieId: 1, deleteFiles: false}, 'DELETE /api/v3/movie/1?deleteFiles=false&addImportExclusion=false'],
    ['radarr_remove_from_queue', {queueId: 1}, `DELETE /api/v3/queue/1?${queue}`],
    ['radarr_grab_release', {guid: 'g', indexerId: 2}, 'POST /api/v3/release', {guid: 'g', indexerId: 2}],
    ['seerr_search', {query: 'a&b'}, 'GET /api/v1/search?query=a%26b&page=1'],
    ['seerr_get_requests', {}, 'GET /api/v1/request?take=20&skip=0&filter=all&sort=added'],
    ['seerr_request_movie', {tmdbId: 5}, 'POST /api/v1/request', {mediaType: 'movie', mediaId: 5}],
    ['seerr_request_tv', {tmdbId: 5, tvdbId: 6}, 'POST /api/v1/request', {mediaType: 'tv', mediaId: 5, tvdbId: 6, seasons: 'all'}],
    ['seerr_request_tv', {tmdbId: 5, tvdbId: 6, seasons: [2]}, 'POST /api/v1/request', {mediaType: 'tv', mediaId: 5, tvdbId: 6, seasons: [2]}],
    ['seerr_approve_request', {requestId: 1}, 'POST /api/v1/request/1/approve', {}],
    ['seerr_decline_request', {requestId: 1}, 'POST /api/v1/request/1/decline', {}],
    ['seerr_movie_recommendations', {tmdbId: 5}, 'GET /api/v1/movie/5/recommendations?page=1'],
    ['seerr_tv_recommendations', {tmdbId: 5, page: 2}, 'GET /api/v1/tv/5/recommendations?page=2'],
    ['seerr_request_by_tmdb', {tmdbId: 5, mediaType: 'movie'}, 'POST /api/v1/request', {mediaType: 'movie', mediaId: 5}],
    ['qbt_list_torrents', {}, 'GET /api/v2/torrents/info?filter=all'],
    ['qbt_delete_torrent', {hash: 'h'}, 'POST /api/v2/torrents/delete', 'hashes=h&deleteFiles=false'],
    ['qbt_add_torrent', {url: 'magnet:?x'}, 'POST /api/v2/torrents/add', 'urls=magnet%3A%3Fx'],
    ['qbt_add_torrent', {url: 'u', savePath: '/d', category: 'c', paused: true}, 'POST /api/v2/torrents/add', 'urls=u&savepath=%2Fd&category=c&paused=true']
];

describe('tools that make one request', () => {
    it.each(cases)('%s %j', async (name, args, request, body) => {
        const calls = fakeFetch({[request]: {ok: true}});
        await expect(run(name, args)).resolves.toEqual({ok: true});
        expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([request]);
        expect(calls[0]?.body).toEqual(body);
    });

    it('refuses a call without its id instead of asking for "undefined"', async () => {
        const calls = fakeFetch({});
        await expect(run('radarr_get_movie')).rejects.toThrow('got undefined');
        expect(calls).toEqual([]);
    });

    it.each([['sonarr', 7], ['radarr', 30]])('%s calendar covers %i days', async (app, days) => {
        const calls = fakeFetch({'GET /api/v3/calendar': []});
        await run(`${app}_get_calendar`);
        const query = new URLSearchParams(calls[0]?.path.split('?')[1]);
        const span = Date.parse(query.get('end') ?? '') - Date.parse(query.get('start') ?? '');
        expect(Math.round(span / 86400000)).toBe(days);
    });

    it('leaves rejected releases out of the interactive searches', async () => {
        fakeFetch({'GET /api/v3/release': [{guid: 'a'}, {guid: 'b', rejected: true}]});
        await expect(run('sonarr_interactive_search', {episodeId: 1})).resolves.toEqual([{guid: 'a'}]);
        await expect(run('radarr_interactive_search', {movieId: 1})).resolves.toEqual([{guid: 'a'}]);
    });

    it('explains when the VPN port file is missing', async () => {
        await expect(run('qbt_sync_vpn_port')).rejects.toThrow('Could not read gluetun forwarded port');
    });
});
