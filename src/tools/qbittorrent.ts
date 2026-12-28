import {qbtGet, qbtMajorVersion, qbtPost} from '../services/qbittorrent.js';
import type {ToolModule} from './types.js';

// qBittorrent takes "all" for every torrent and "|" between several, and ignores a hash that it
// doesn't know. The 40 characters are also right for version 2 torrents: it knows those by the
// first 40 of their 64, which is the "hash" in its list.
const oneHash = (hash: unknown): string => {
    if (typeof hash === 'string' && /^[0-9a-f]{40}$/i.test(hash)) return hash;
    throw new Error('hash must be the "hash" of one torrent from qbt_list_torrents (40 hexadecimal characters), '
        + `got ${JSON.stringify(hash)}`);
};

// Version 5 renamed "paused" to "stopped". For a filter that a version doesn't know, it gives every
// torrent and no error, so it has to be the word of the version that answers. Both versions know
// "errored" and not "error", the word that this tool used to name.
const filterWord = async (filter: string): Promise<string> => {
    if (filter === 'error') return 'errored';
    if (filter !== 'paused' && filter !== 'stopped') return filter;
    return await qbtMajorVersion() >= 5 ? 'stopped' : 'paused';
};

export const qbtTools: ToolModule[] = [
    {
        name: 'qbt_list_torrents',
        description: 'List all torrents with their state, download speed, upload speed, and seed count.',
        inputSchema: {
            type: 'object',
            properties: {
                filter: {
                    type: 'string',
                    description: 'Filter by state: all, downloading, seeding, completed, paused (or stopped, the same), stalled, errored (default: all)'
                }
            }
        },
        handle: async (args) => {
            const filter = await filterWord((args.filter as string | undefined) ?? 'all');
            return qbtGet(`/api/v2/torrents/info?filter=${filter}`);
        }
    },
    {
        name: 'qbt_delete_torrent',
        description: 'Delete a torrent from qBittorrent. Optionally delete the downloaded files from disk.',
        inputSchema: {
            type: 'object',
            properties: {
                hash: {type: 'string', description: 'The "hash" of one torrent from qbt_list_torrents (40 hexadecimal characters)'},
                deleteFiles: {type: 'boolean', description: 'Also delete downloaded files from disk (default: false)'}
            },
            required: ['hash']
        },
        handle: async (args) => {
            const params = new URLSearchParams({
                hashes: oneHash(args.hash),
                deleteFiles: String((args.deleteFiles as boolean | undefined) ?? false)
            });
            return qbtPost('/api/v2/torrents/delete', params);
        }
    },
    {
        name: 'qbt_sync_vpn_port',
        description: 'Read the current VPN forwarded port from gluetun and update qBittorrent listen port to match. Run this if downloads are stalled after a VPN reconnect.',
        inputSchema: {type: 'object', properties: {}},
        handle: async () => {
            const portFile = '/tmp/gluetun/forwarded_port';
            const {readFile} = await import('node:fs/promises');
            let port: number;
            try {
                const raw = await readFile(portFile, 'utf-8');
                port = parseInt(raw.trim(), 10);
                if (isNaN(port)) throw new Error(`Invalid port in ${portFile}: ${raw}`);
            } catch (err) {
                throw new Error(`Could not read gluetun forwarded port: ${String(err)}`, {cause: err});
            }
            const params = new URLSearchParams({
                json: JSON.stringify({listen_port: port, random_port: false, upnp: false})
            });
            await qbtPost('/api/v2/app/setPreferences', params);
            return {updated: true, listen_port: port};
        }
    },
    {
        name: 'qbt_add_torrent',
        description: 'Add a torrent to qBittorrent via magnet link or torrent URL.',
        inputSchema: {
            type: 'object',
            properties: {
                url: {type: 'string', description: 'Magnet link (magnet:?xt=...) or URL to a .torrent file'},
                savePath: {type: 'string', description: 'Download destination path. Omit to use qBittorrent default.'},
                category: {type: 'string', description: 'Category label to assign (optional)'},
                paused: {type: 'boolean', description: 'Add in paused state, called stopped in qBittorrent 5 (default: false)'}
            },
            required: ['url']
        },
        handle: async (args) => {
            const params = new URLSearchParams({urls: String(args.url)});
            if (args.savePath) params.set('savepath', args.savePath as string);
            if (args.category) params.set('category', args.category as string);
            if (args.paused === true) {
                // Version 4 reads only "paused", and version 5 only "stopped".
                params.set('paused', 'true');
                params.set('stopped', 'true');
            }
            return qbtPost('/api/v2/torrents/add', params);
        }
    }
];
