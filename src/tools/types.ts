export interface ToolInputSchema {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
}

export interface ToolModule {
    name: string;
    description: string;
    inputSchema: ToolInputSchema;
    handle: (args: Record<string, unknown>) => Promise<unknown>;
}

/** One page of posters for the discovery UI, with short keys to keep the answer small. */
export interface DiscoverPage {
    type: string;
    page: number;
    totalPages: number;
    /** The order asked for; missing for lists in a fixed order (trending, top rated). */
    sort?: string;
    /** What such a list holds: TMDB names some orders differently for movies and TV. */
    media?: 'movie' | 'tv';
    items: Record<string, unknown>[];
}
