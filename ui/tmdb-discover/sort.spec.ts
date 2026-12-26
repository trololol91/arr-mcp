import {expect, it} from 'vitest';

import {sortOptions} from './sort.js';

it.each([
    ['popular_movies', ['popularity.desc', 'vote_average.desc', 'primary_release_date.desc']],
    ['popular_tv', ['popularity.desc', 'vote_average.desc', 'first_air_date.desc']],
    ['airing_tv', ['popularity.desc', 'vote_average.desc', 'first_air_date.desc']],
    // Its own order comes first: without a button for it, there is no way back to it.
    ['upcoming', ['primary_release_date.asc', 'popularity.desc', 'vote_average.desc', 'primary_release_date.desc']]
])('%s offers the orders that TMDB has for it', (type, values) => {
    expect(sortOptions(type).map((o) => o.value)).toEqual(values);
});
