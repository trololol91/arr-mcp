import {anilistQuery, currentSeason} from '../services/anilist.js';
import type {ToolModule} from './types.js';

const MEDIA_FIELDS = `
    id
    idMal
    title { romaji english native }
    type
    episodes
    season
    seasonYear
    status
    genres
    averageScore
    description(asHtml: false)
    studios(isMain: true) { nodes { name } }
    coverImage { large }
`;

const SORT_MAP: Record<string, string> = {
    'score-desc': 'SCORE_DESC',
    'score-asc': 'SCORE',
    'title': 'TITLE_ROMAJI',
    'ep-desc': 'EPISODES_DESC'
};
/** The order that makes a list what its name says, used until the user picks another one. */
const DEFAULT_SORT: Record<string, string> = {
    trending: 'TRENDING_DESC',
    popular: 'POPULARITY_DESC'
};
const toGqlSort = (type: string, sort = ''): string =>
    SORT_MAP[sort] ?? DEFAULT_SORT[type] ?? 'SCORE_DESC';

const PAGE_QUERY = (extraFilter = ''): string => `
    query ($page: Int, $perPage: Int, $sort: [MediaSort]) {
        Page(page: $page, perPage: $perPage) {
            pageInfo { hasNextPage }
            media(${extraFilter}sort: $sort, type: ANIME, isAdult: false) {
                ${MEDIA_FIELDS}
            }
        }
    }
`;

const SEASONAL_QUERY = `
    query ($season: MediaSeason, $year: Int, $page: Int, $perPage: Int, $sort: [MediaSort]) {
        Page(page: $page, perPage: $perPage) {
            pageInfo { hasNextPage }
            media(season: $season, seasonYear: $year, type: ANIME, sort: $sort, isAdult: false) {
                ${MEDIA_FIELDS}
            }
        }
    }
`;

const SEARCH_SIMPLE_QUERY = `
    query ($search: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
        Page(page: $page, perPage: $perPage) {
            pageInfo { hasNextPage }
            media(search: $search, type: ANIME, sort: $sort, isAdult: false) {
                ${MEDIA_FIELDS}
            }
        }
    }
`;

interface Recommendations {nodes: {mediaRecommendation: Record<string, unknown>}[]}

interface PageResponse {Page: {pageInfo: {hasNextPage: boolean}; media: Record<string, unknown>[]}}

export interface AnilistMedia {
    anilistId: unknown;
    malId: unknown;
    title: {romaji: string | undefined; english: string | null};
    episodes: unknown;
    season: string | null;
    status: unknown;
    genres: unknown;
    score: unknown;
    studio: string | null;
    description: string | null;
    img: string | null;
}

const formatMedia = (m: Record<string, unknown>): AnilistMedia => ({
    anilistId: m.id,
    malId: m.idMal,
    title: {
        romaji: (m.title as Record<string, string>).romaji,
        english: (m.title as Record<string, string | null>).english ?? null
    },
    episodes: m.episodes ?? null,
    season: m.season ? `${m.season as string} ${m.seasonYear as number}` : null,
    status: m.status,
    genres: m.genres,
    score: m.averageScore ?? null,
    studio: ((m.studios as {nodes: {name: string}[]})?.nodes?.[0])?.name ?? null,
    description: m.description ? (m.description as string).replace(/<[^>]+>/g, '').slice(0, 300) : null,
    img: (m.coverImage as {large?: string} | undefined)?.large ?? null
});

/** The same item with short keys, to keep the answer small. */
export const trimAnilistItem = (m: AnilistMedia): Record<string, unknown> => ({
    id: m.anilistId,
    ro: m.title.romaji,
    en: m.title.english ?? null,
    ep: m.episodes ?? null,
    sc: m.score ?? null,
    st: m.status,
    ss: m.season ?? null,
    ge: ((m.genres as string[]) ?? []).slice(0, 3),
    su: m.studio ?? null,
    dsc: m.description ?? null,
    img: m.img ?? null
});

export const ANILIST_PAGE_TYPES = ['trending', 'popular', 'seasonal', 'search'];

/** The only type that uses each of these options. */
const OPTION_TYPES = {query: 'search', season: 'seasonal', year: 'seasonal'} as const;

export const fetchAnilistUI = async (
    type: string,
    opts: {page?: number; season?: string; year?: number; query?: string; sort?: string}
): Promise<{hasNextPage: boolean; media: AnilistMedia[]}> => {
    if (!ANILIST_PAGE_TYPES.includes(type)) throw new Error(`Unknown AniList UI type: ${type}`);
    for (const [name, only] of Object.entries(OPTION_TYPES)) {
        if (type !== only && opts[name as keyof typeof OPTION_TYPES] !== undefined) {
            throw new Error(`${name} works only with type "${only}", not "${type}"`);
        }
    }
    const page = opts.page ?? 1;
    const sort = [toGqlSort(type, opts.sort)];
    let data: PageResponse;

    switch (type) {
        case 'trending':
        case 'popular':
            data = await anilistQuery(PAGE_QUERY(), {page, perPage: 10, sort}) as PageResponse;
            break;
        case 'seasonal': {
            const {season: defSeason, year: defYear} = currentSeason();
            data = await anilistQuery(SEASONAL_QUERY, {
                season: opts.season ?? defSeason,
                year: opts.year ?? defYear,
                page, perPage: 10, sort
            }) as PageResponse;
            break;
        }
        default: {   // search
            if (!opts.query) throw new Error('query is required for type=search');
            data = await anilistQuery(SEARCH_SIMPLE_QUERY, {
                search: opts.query, page, perPage: 10, sort
            }) as PageResponse;
            break;
        }
    }

    return {hasNextPage: data.Page.pageInfo.hasNextPage, media: data.Page.media.map(formatMedia)};
};

export const anilistTools: ToolModule[] = [
    {
        name: 'anilist_trending',
        description: 'Get currently trending anime from AniList.',
        inputSchema: {
            type: 'object',
            properties: {
                page: {type: 'number', description: 'Page number (default 1)'},
                perPage: {type: 'number', description: 'Results per page, max 50 (default 20)'}
            }
        },
        handle: async (args) => {
            const data = await anilistQuery(PAGE_QUERY(), {
                page: (args.page) ?? 1,
                perPage: Math.min((args.perPage as number | undefined) ?? 20, 50),
                sort: ['TRENDING_DESC']
            }) as PageResponse;
            return data.Page.media.map(formatMedia);
        }
    },
    {
        name: 'anilist_popular',
        description: 'Get all-time most popular anime from AniList.',
        inputSchema: {
            type: 'object',
            properties: {
                page: {type: 'number', description: 'Page number (default 1)'},
                perPage: {type: 'number', description: 'Results per page, max 50 (default 20)'}
            }
        },
        handle: async (args) => {
            const data = await anilistQuery(PAGE_QUERY(), {
                page: (args.page) ?? 1,
                perPage: Math.min((args.perPage as number | undefined) ?? 20, 50),
                sort: ['POPULARITY_DESC']
            }) as PageResponse;
            return data.Page.media.map(formatMedia);
        }
    },
    {
        name: 'anilist_seasonal',
        description: 'Get anime airing in a specific season. Defaults to the current season.',
        inputSchema: {
            type: 'object',
            properties: {
                season: {type: 'string', description: 'Season: WINTER, SPRING, SUMMER, or FALL. Defaults to current season.'},
                year: {type: 'number', description: 'Year. Defaults to current year.'},
                page: {type: 'number', description: 'Page number (default 1)'},
                perPage: {type: 'number', description: 'Results per page, max 50 (default 20)'}
            }
        },
        handle: async (args) => {
            const {season: defaultSeason, year: defaultYear} = currentSeason();
            const data = await anilistQuery(SEASONAL_QUERY, {
                season: (args.season) ?? defaultSeason,
                year: (args.year) ?? defaultYear,
                page: (args.page) ?? 1,
                perPage: Math.min((args.perPage as number | undefined) ?? 20, 50),
                sort: ['POPULARITY_DESC']
            }) as PageResponse;
            return data.Page.media.map(formatMedia);
        }
    },
    {
        name: 'anilist_search',
        description: 'Search for an anime on AniList by title. Also returns recommendations for the top result.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {type: 'string', description: 'Anime title to search for'},
                page: {type: 'number', description: 'Page number (default 1)'},
                perPage: {type: 'number', description: 'Results per page, max 50 (default 10)'}
            },
            required: ['query']
        },
        handle: async (args) => {
            const data = await anilistQuery(`
                query ($search: String, $page: Int, $perPage: Int) {
                    Page(page: $page, perPage: $perPage) {
                        pageInfo { hasNextPage }
                        media(search: $search, type: ANIME, isAdult: false) {
                            ${MEDIA_FIELDS}
                            recommendations(sort: RATING_DESC, perPage: 10) {
                                nodes {
                                    mediaRecommendation {
                                        id
                                        idMal
                                        title { romaji english }
                                        episodes
                                        season
                                        seasonYear
                                        status
                                        genres
                                        averageScore
                                        studios(isMain: true) { nodes { name } }
                                        coverImage { large }
                                    }
                                }
                            }
                        }
                    }
                }
            `, {
                search: args.query,
                page: (args.page) ?? 1,
                perPage: Math.min((args.perPage as number | undefined) ?? 10, 50)
            }) as PageResponse;

            return (data.Page.media).map((m) => ({
                ...formatMedia(m),
                recommendations: ((m.recommendations as Recommendations | undefined)?.nodes ?? [])
                    .map((n) => n.mediaRecommendation)
                    .filter(Boolean)
                    .map(formatMedia)
            }));
        }
    },
    {
        name: 'anilist_get_description',
        description: 'Get the full description for an anime by AniList ID. Used by the browser UI to expand truncated descriptions.',
        inputSchema: {
            type: 'object',
            properties: {
                id: {type: 'number', description: 'AniList media ID (id field from search results)'}
            },
            required: ['id']
        },
        handle: async (args) => {
            const data = await anilistQuery(`
                query ($id: Int) { Media(id: $id) { description(asHtml: false) } }
            `, {id: args.id}) as {Media: {description?: string | null}};
            return (data.Media.description ?? '').replace(/<[^>]+>/g, '');
        }
    },
    {
        name: 'anilist_ui_page',
        description: 'Fetch a page of anime for the AniList browser UI — used for Load More pagination. type: trending, popular, seasonal, search.',
        inputSchema: {
            type: 'object',
            properties: {
                type: {type: 'string', description: 'trending, popular, seasonal, or search'},
                page: {type: 'number', description: 'Page number'},
                query: {type: 'string', description: 'Search query (required for type=search)'},
                season: {type: 'string', description: 'Override season for type=seasonal (WINTER/SPRING/SUMMER/FALL)'},
                year: {type: 'number', description: 'Override year for type=seasonal'},
                sort: {type: 'string', description: 'Sort order: score-desc, score-asc, title, ep-desc. Default: the list\'s own order (trending, popular), otherwise score-desc'}
            },
            required: ['type', 'page']
        },
        handle: async (args) => {
            const {hasNextPage, media} = await fetchAnilistUI(
                args.type as string,
                {
                    page: args.page as number,
                    query: args.query as string | undefined,
                    season: args.season as string | undefined,
                    year: args.year as number | undefined,
                    sort: args.sort as string | undefined
                }
            );
            const items = media.map(trimAnilistItem);
            return {type: args.type, page: args.page, hasNextPage, items};
        }
    }
];
