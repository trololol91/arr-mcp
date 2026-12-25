import {SeerrError, serrGet, serrPost} from '../services/seerr.js';
import {text} from './args.js';
import type {ToolModule} from './types.js';

/** TMDB numbers movies and shows separately, so a guess here would pick the wrong title. */
const isMovie = (mediaType: unknown): boolean => {
    if (mediaType !== 'movie' && mediaType !== 'tv') {
        throw new Error(`mediaType must be "movie" or "tv", got ${JSON.stringify(mediaType)}`);
    }
    return mediaType === 'movie';
};

const DISCOVER_PATHS = new Map<unknown, string>([
    ['trending', '/discover/trending'],
    ['popular_movies', '/discover/movies'],
    ['popular_tv', '/discover/tv'],
    ['upcoming', '/discover/movies/upcoming']
]);

export const serrTools: ToolModule[] = [
    {
        name: 'seerr_search',
        description: 'Search Seerr for movies or TV shows. Returns title, year, mediaType, tmdbId, tvdbId, and current request status.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {type: 'string', description: 'Movie or TV show title to search for'},
                page: {type: 'number', description: 'Page number (default 1)'}
            },
            required: ['query']
        },
        handle: async (args) => serrGet(`/search?query=${encodeURIComponent(String(args.query))}&page=${(args.page as number | undefined) ?? 1}`)
    },
    {
        name: 'seerr_get_requests',
        description: 'List media requests in Seerr. Filter by status to see pending approvals or in-progress downloads.',
        inputSchema: {
            type: 'object',
            properties: {
                filter: {
                    type: 'string',
                    description: 'Status filter: all, approved, pending, declined, processing, available (default: all)'
                },
                pageSize: {type: 'number', description: 'Number of results (default 20)'}
            }
        },
        handle: async (args) => {
            const filter = (args.filter as string | undefined) ?? 'all';
            const take = (args.pageSize as number | undefined) ?? 20;
            return serrGet(`/request?take=${take}&skip=0&filter=${filter}&sort=added`);
        }
    },
    {
        name: 'seerr_request_movie',
        description: 'Submit a request for a movie. Use seerr_search first to get the tmdbId.',
        inputSchema: {
            type: 'object',
            properties: {
                tmdbId: {type: 'number', description: 'TMDB id from seerr_search (id field for movies)'}
            },
            required: ['tmdbId']
        },
        handle: async (args) => serrPost('/request', {mediaType: 'movie', mediaId: args.tmdbId})
    },
    {
        name: 'seerr_request_tv',
        description: 'Submit a request for a TV show or specific seasons. Use seerr_search first to get the tvdbId.',
        inputSchema: {
            type: 'object',
            properties: {
                tvdbId: {type: 'number', description: 'TVDB id from seerr_search (tvdbId field for TV shows)'},
                tmdbId: {type: 'number', description: 'TMDB id from seerr_search (id field for TV shows)'},
                seasons: {
                    type: 'array',
                    items: {type: 'number'},
                    description: 'Specific season numbers to request. Omit to request all seasons.'
                }
            },
            required: ['tvdbId', 'tmdbId']
        },
        handle: async (args) => {
            const body: Record<string, unknown> = {
                mediaType: 'tv',
                mediaId: args.tmdbId,
                tvdbId: args.tvdbId
            };
            body.seasons = args.seasons !== undefined ? args.seasons : 'all';
            return serrPost('/request', body);
        }
    },
    {
        name: 'seerr_approve_request',
        description: 'Approve a pending media request.',
        inputSchema: {
            type: 'object',
            properties: {
                requestId: {type: 'number', description: 'Request id from seerr_get_requests'}
            },
            required: ['requestId']
        },
        handle: async (args) => serrPost(`/request/${text(args.requestId)}/approve`, {})
    },
    {
        name: 'seerr_decline_request',
        description: 'Decline a pending media request.',
        inputSchema: {
            type: 'object',
            properties: {
                requestId: {type: 'number', description: 'Request id from seerr_get_requests'}
            },
            required: ['requestId']
        },
        handle: async (args) => serrPost(`/request/${text(args.requestId)}/decline`, {})
    },
    {
        name: 'seerr_discover',
        description: 'List what is trending, popular or coming soon, without the titles on the Seerr blocklist. '
            + 'type: trending (movies and TV shows), popular_movies, popular_tv, upcoming (movies releasing soon).',
        inputSchema: {
            type: 'object',
            properties: {
                type: {type: 'string', description: 'trending, popular_movies, popular_tv, or upcoming'},
                page: {type: 'number', description: 'Page number (default 1)'}
            },
            required: ['type']
        },
        handle: async (args) => {
            const path = DISCOVER_PATHS.get(args.type);
            if (!path) {
                throw new Error(`Unknown type: ${JSON.stringify(args.type)}. Valid: ${[...DISCOVER_PATHS.keys()].join(', ')}`);
            }
            const raw = await serrGet(`${path}?page=${(args.page as number | undefined) ?? 1}`) as DiscoverRaw;
            return {...raw, results: await applyBlocklistFilter(raw.results)};
        }
    },
    {
        name: 'seerr_recommendations',
        description: 'Get recommendations based on a specific movie or TV show.',
        inputSchema: {
            type: 'object',
            properties: {
                tmdbId: {type: 'number', description: 'TMDB id of the movie or TV show to base recommendations on (id field from seerr_search)'},
                mediaType: {type: 'string', description: 'What the id belongs to: movie or tv'},
                page: {type: 'number', description: 'Page number (default 1)'}
            },
            required: ['tmdbId', 'mediaType']
        },
        handle: async (args) => {
            const kind = isMovie(args.mediaType) ? 'movie' : 'tv';
            return serrGet(`/${kind}/${text(args.tmdbId)}/recommendations?page=${(args.page as number | undefined) ?? 1}`);
        }
    },
    {
        name: 'seerr_get_overview',
        description: 'Get the full overview/description for a movie or TV show by TMDB id. Used by the discovery UI to expand truncated overviews.',
        inputSchema: {
            type: 'object',
            properties: {
                tmdbId: {type: 'number', description: 'TMDB id'},
                mediaType: {type: 'string', description: 'movie or tv'}
            },
            required: ['tmdbId', 'mediaType']
        },
        handle: async (args) => {
            const path = isMovie(args.mediaType) ? `/movie/${text(args.tmdbId)}` : `/tv/${text(args.tmdbId)}`;
            const details = await serrGet(path) as {overview?: string};
            return details.overview ?? '';
        }
    },
    {
        name: 'seerr_get_ratings',
        description: 'Get Rotten Tomatoes and IMDB ratings for a movie or TV show by TMDB id. Movies return both RT and IMDB; TV shows return RT only.',
        inputSchema: {
            type: 'object',
            properties: {
                tmdbId: {type: 'number', description: 'TMDB id'},
                mediaType: {type: 'string', description: 'movie or tv'}
            },
            required: ['tmdbId', 'mediaType']
        },
        handle: async (args) => {
            const path = isMovie(args.mediaType)
                ? `/movie/${text(args.tmdbId)}/ratingscombined`
                : `/tv/${text(args.tmdbId)}/ratings`;
            try {
                return await serrGet(path);
            } catch (err: unknown) {
                if (err instanceof SeerrError && err.status === 404) return {};
                throw err;
            }
        }
    },
    {
        name: 'seerr_request_by_tmdb',
        description: 'Request a movie or TV show by TMDB id only — use this from the discovery UI. For TV shows, tvdbId is looked up automatically.',
        inputSchema: {
            type: 'object',
            properties: {
                tmdbId: {type: 'number', description: 'TMDB id'},
                mediaType: {type: 'string', description: 'movie or tv'}
            },
            required: ['tmdbId', 'mediaType']
        },
        handle: async (args) => {
            if (isMovie(args.mediaType)) {
                return serrPost('/request', {mediaType: 'movie', mediaId: args.tmdbId});
            }
            const details = await serrGet(`/tv/${text(args.tmdbId)}`) as {externalIds?: {tvdbId?: number}};
            const tvdbId = details.externalIds?.tvdbId;
            if (!tvdbId) throw new Error('Could not resolve TVDB id for this TV show');
            return serrPost('/request', {mediaType: 'tv', mediaId: args.tmdbId, tvdbId, seasons: 'all'});
        }
    },
    {
        name: 'seerr_request_by_title',
        description: 'Search Seerr by title and request the first TV show match. Used by the AniList UI — tries romaji title first, then english as fallback.',
        inputSchema: {
            type: 'object',
            properties: {
                title: {type: 'string', description: 'Primary title to search (romaji)'},
                altTitle: {type: 'string', description: 'Alternative title if primary not found (english)'}
            },
            required: ['title']
        },
        handle: async (args) => {
            const titles = [args.title as string];
            if (args.altTitle) titles.push(args.altTitle as string);

            for (const t of titles) {
                const results = await serrGet(`/search?query=${encodeURIComponent(t)}&page=1`) as {results?: Record<string, unknown>[]};
                const tvResult = (results.results ?? []).find((r) => r.mediaType === 'tv');
                if (tvResult) {
                    const details = await serrGet(`/tv/${text(tvResult.id)}`) as {externalIds?: {tvdbId?: number}};
                    const tvdbId = details.externalIds?.tvdbId;
                    if (!tvdbId) continue;
                    return serrPost('/request', {mediaType: 'tv', mediaId: tvResult.id, tvdbId, seasons: 'all'});
                }
            }
            throw new Error(`"${args.title as string}" not found in Seerr`);
        }
    }
];

interface DiscoverRaw {page: number; totalPages: number; results: Record<string, unknown>[]}

export const applyBlocklistFilter = async (
    results: Record<string, unknown>[]
): Promise<Record<string, unknown>[]> => {
    const [settings, bl] = await Promise.all([
        serrGet('/settings/main') as Promise<{blocklistLanguage?: string; blocklistRegion?: string}>,
        serrGet('/blocklist?take=1000') as Promise<{results: {tmdbId: number}[]}>
    ]);
    const blockedLangs = new Set((settings.blocklistLanguage ?? '').split(',').map((l) => l.trim()).filter(Boolean));
    const blockedRegions = new Set((settings.blocklistRegion ?? '').split(',').map((r) => r.trim()).filter(Boolean));
    const blockedIds = new Set(bl.results.map((r) => r.tmdbId));
    return results.filter((r) => {
        if (blockedIds.has(r.id as number)) return false;
        if (blockedLangs.size && blockedLangs.has(r.originalLanguage as string)) return false;
        if (blockedRegions.size) {
            const countries = r.originCountry as string[] | undefined;
            if (countries?.some((c) => blockedRegions.has(c))) return false;
        }
        return true;
    });
};
