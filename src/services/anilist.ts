import {fetchFrom, parseJson} from './fetch.js';

// ANILIST_URL is only for the end-to-end tests, which use a stand-in.
const baseUrl = (): string => process.env.ANILIST_URL ?? 'https://graphql.anilist.co';

export const anilistQuery = async (
    query: string,
    variables: Record<string, unknown> = {}
): Promise<unknown> => {
    const res = await fetchFrom('AniList', baseUrl(), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
        body: JSON.stringify({query, variables})
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`AniList API error ${res.status}: ${text}`);
    }
    const json = parseJson('AniList', await res.text()) as {
        data: unknown;
        errors?: {message: string}[];
    };
    if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
    return json.data;
};

export const currentSeason = (): {season: string; year: number} => {
    const month = new Date().getMonth() + 1;
    const year = new Date().getFullYear();
    const season = month <= 3 ? 'WINTER' : month <= 6 ? 'SPRING' : month <= 9 ? 'SUMMER' : 'FALL';
    return {season, year};
};
