import {fetchFrom, parseJson} from './fetch.js';

// TMDB_URL is only for the end-to-end tests, which use a stand-in.
const baseUrl = (): string => process.env.TMDB_URL ?? 'https://api.themoviedb.org/3';

const apiKey = (): string => {
    const key = process.env.TMDB_API_KEY;
    if (!key) throw new Error('TMDB_API_KEY is not set');
    return key;
};

export const tmdbGet = async (
    path: string,
    params: Record<string, string> = {}
): Promise<unknown> => {
    const url = new URL(`${baseUrl()}${path}`);
    url.searchParams.set('api_key', apiKey());
    for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, v);
    }
    const res = await fetchFrom('TMDB', url.toString());
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`TMDB GET ${path} → ${res.status}: ${text}`);
    }
    return parseJson('TMDB', await res.text());
};

interface Genre {id: number; name: string}
interface GenreCache {genres: Genre[]; ts: number}

const movieGenreCache: GenreCache = {genres: [], ts: 0};
const tvGenreCache: GenreCache = {genres: [], ts: 0};
const CACHE_TTL = 24 * 60 * 60 * 1000;

const getGenres = async (mediaType: 'movie' | 'tv'): Promise<Genre[]> => {
    const cache = mediaType === 'movie' ? movieGenreCache : tvGenreCache;
    if (cache.genres.length > 0 && Date.now() - cache.ts < CACHE_TTL) return cache.genres;
    const data = await tmdbGet(`/genre/${mediaType}/list`) as {genres: Genre[]};
    cache.genres = data.genres;
    cache.ts = Date.now();
    return cache.genres;
};

const MAX_LISTED = 40;

/** The ids of the names. An unknown name is an error: ignoring it would hide a typo. */
const idsOf = (what: string, names: string[], known: Map<string, number>): number[] => {
    const ids = new Map([...known].map(([name, id]) => [name.toLowerCase(), id]));
    return names.map((name) => {
        const id = ids.get(name.trim().toLowerCase());
        if (id !== undefined) return id;
        const list = [...known.keys()];
        const more = list.length > MAX_LISTED ? `, and ${list.length - MAX_LISTED} more` : '';
        throw new Error(`Unknown ${what}: "${name}". Valid: ${list.slice(0, MAX_LISTED).join(', ')}${more}`);
    });
};

export const resolveGenreIds = async (mediaType: 'movie' | 'tv', names: string[]): Promise<number[]> => {
    const genres = await getGenres(mediaType);
    return idsOf(`${mediaType} genre`, names, new Map(genres.map((g) => [g.name, g.id])));
};

export const resolveGenreNames = async (mediaType: 'movie' | 'tv', ids: number[]): Promise<string[]> => {
    const genres = await getGenres(mediaType);
    const idMap = new Map(genres.map((g) => [g.id, g.name]));
    return ids.map((id) => idMap.get(id) ?? String(id));
};

interface WatchProvider {provider_id: number; provider_name: string}
interface WatchProviderCache {providers: WatchProvider[]; ts: number}

const providerCache = new Map<string, WatchProviderCache>();

const getWatchProviders = async (mediaType: 'movie' | 'tv', watchRegion: string): Promise<WatchProvider[]> => {
    const cacheKey = `${mediaType}:${watchRegion}`;
    const cached = providerCache.get(cacheKey);
    if (cached && cached.providers.length > 0 && Date.now() - cached.ts < CACHE_TTL) {
        return cached.providers;
    }
    const data = await tmdbGet(`/watch/providers/${mediaType}`, {watch_region: watchRegion}) as {results: WatchProvider[]};
    providerCache.set(cacheKey, {providers: data.results, ts: Date.now()});
    return data.results;
};

export const resolveWatchProviderIds = async (mediaType: 'movie' | 'tv', names: string[], watchRegion = 'US'): Promise<number[]> => {
    const providers = await getWatchProviders(mediaType, watchRegion);
    return idsOf(
        `watch provider in ${watchRegion}`,
        names,
        new Map(providers.map((p) => [p.provider_name, p.provider_id]))
    );
};
