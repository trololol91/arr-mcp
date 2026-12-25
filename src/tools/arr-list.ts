import type {ToolModule} from './types.js';

interface ArrListOptions {
    prefix: 'sonarr' | 'radarr';
    name: 'Sonarr' | 'Radarr';
    get: (path: string) => Promise<unknown>;
    /** What the calendar and the missing list show. */
    items: string;
    calendarDays: number;
    missingSortKey: string;
}

const PATHS = new Map<unknown, string>([
    ['queue', '/queue?pageSize=50'],
    ['calendar', '/calendar'],
    ['missing', '/wanted/missing'],
    ['health', '/health'],
    ['disk_space', '/diskspace'],
    ['tags', '/tag'],
    ['release_profiles', '/releaseprofile']
]);

/** The only type that uses each of these options. */
const OPTION_TYPES = {days: 'calendar', pageSize: 'missing'};

/** The tool for everything that Sonarr and Radarr can only list, one per app. */
export const arrListTool = (app: ArrListOptions): ToolModule => ({
    name: `${app.prefix}_list`,
    description: `List something from ${app.name}; this only reads. type: queue (downloading or pending), `
        + `calendar (upcoming ${app.items}), missing (monitored ${app.items} that are not downloaded yet), `
        + 'health (warnings and errors), disk_space (free space on the root folders), tags, '
        + 'release_profiles (including blocked release groups).',
    inputSchema: {
        type: 'object',
        properties: {
            type: {type: 'string', description: 'queue, calendar, missing, health, disk_space, tags, or release_profiles'},
            days: {type: 'number', description: `Days ahead to look, only for type=calendar (default ${app.calendarDays})`},
            pageSize: {type: 'number', description: 'Number of results, only for type=missing (default 20)'}
        },
        required: ['type']
    },
    handle: async (args) => {
        const {type} = args;
        const path = PATHS.get(type);
        if (!path) {
            throw new Error(`Unknown type: ${JSON.stringify(type)}. Valid: ${[...PATHS.keys()].join(', ')}`);
        }
        for (const [option, only] of Object.entries(OPTION_TYPES)) {
            if (type !== only && args[option] !== undefined) {
                throw new Error(`${option} works only with type "${only}", not "${String(type)}"`);
            }
        }
        if (type === 'calendar') {
            const days = (args.days as number | undefined) ?? app.calendarDays;
            const start = new Date().toISOString();
            const end = new Date(Date.now() + days * 86400000).toISOString();
            return app.get(`${path}?start=${start}&end=${end}`);
        }
        if (type === 'missing') {
            const pageSize = (args.pageSize as number | undefined) ?? 20;
            return app.get(`${path}?pageSize=${pageSize}&sortKey=${app.missingSortKey}&sortDir=desc`);
        }
        return app.get(path);
    }
});
