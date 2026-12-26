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
    /** The order that TMDB was asked for; missing for lists with an order of their own. */
    sort?: string;
    items: Record<string, unknown>[];
}
