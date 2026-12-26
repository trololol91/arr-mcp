export interface SortOption {label: string; value: string}

/** The orders that a list offers as buttons. TMDB names the date of a show differently. */
export const sortOptions = (type: string, media?: 'movie' | 'tv'): SortOption[] => {
    const date = media === 'tv' ? 'first_air_date' : 'primary_release_date';
    return [
        ...(type === 'upcoming' ? [{label: 'Soonest', value: `${date}.asc`}] : []),
        {label: 'Popular', value: 'popularity.desc'},
        {label: 'Top Rated', value: 'vote_average.desc'},
        {label: 'Newest', value: `${date}.desc`}
    ];
};
