import {expect, it} from 'vitest';

import {sortOptions} from './sort.js';

it.each([
    ['popular_movies', 'movie', ['popularity.desc', 'vote_average.desc', 'primary_release_date.desc']],
    ['popular_tv', 'tv', ['popularity.desc', 'vote_average.desc', 'first_air_date.desc']],
    ['airing_tv', 'tv', ['popularity.desc', 'vote_average.desc', 'first_air_date.desc']],
    ['a_later_list', 'tv', ['popularity.desc', 'vote_average.desc', 'first_air_date.desc']],
    // Its own order comes first: without a button for it, there is no way back to it.
    ['upcoming', 'movie', [
        'primary_release_date.asc', 'popularity.desc', 'vote_average.desc', 'primary_release_date.desc'
    ]]
] as const)('%s (%s) offers the orders that TMDB has for it', (type, media, values) => {
    expect(sortOptions(type, media).map((o) => o.value)).toEqual(values);
});
