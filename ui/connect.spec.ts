import type {App} from '@modelcontextprotocol/ext-apps';
import {afterEach, expect, it, vi} from 'vitest';

import {connect} from './connect.js';

type Theme = 'light' | 'dark';
type Page = Pick<App, 'connect' | 'getHostContext' | 'onhostcontextchanged'>;

/** A page on a device with this theme, in a chat app that answers with this context. */
const open = (device: Theme, context?: {theme?: Theme}): {app: Page; theme: () => Theme} => {
    const dataset: {theme?: Theme} = {};
    vi.stubGlobal('document', {documentElement: {dataset}});
    vi.stubGlobal('window', {
        parent: {},
        matchMedia: (query: string) => ({matches: query === `(prefers-color-scheme: ${device})`})
    });
    let connected = false;
    const app: Page = {
        connect: () => { connected = true; return Promise.resolve(); },
        getHostContext: () => connected ? context : undefined,
        onhostcontextchanged: undefined
    };
    // The pages are light unless the attribute says dark.
    return {app, theme: () => dataset.theme ?? 'light'};
};

afterEach(() => { vi.unstubAllGlobals(); });

it.each([
    ['light', {theme: 'dark'}, 'dark'],
    ['dark', {theme: 'light'}, 'light'],
    ['dark', {theme: 'dark'}, 'dark'],
    ['light', {}, 'light'],
    ['dark', {}, 'dark'],
    ['dark', undefined, 'dark']
] as const)('on a %s device, a chat app that gives %j gets a %s page', async (device, context, shown) => {
    const {app, theme} = open(device, context);
    const connection = connect(app as App);
    expect(theme()).toBe(device);   // the chat app has not answered yet
    await connection;
    expect(theme()).toBe(shown);
});

it('follows the chat app when it changes its theme, and only then', async () => {
    const {app, theme} = open('light', {theme: 'dark'});
    await connect(app as App);
    app.onhostcontextchanged?.({theme: 'light'});
    expect(theme()).toBe('light');
    app.onhostcontextchanged?.({theme: 'dark'});
    app.onhostcontextchanged?.({locale: 'en'});
    expect(theme()).toBe('dark');
});

it('keeps the device\'s theme and fails when there is no connection', async () => {
    const {app, theme} = open('dark');
    app.connect = () => Promise.reject(new Error('no answer'));
    await expect(connect(app as App)).rejects.toThrow('no answer');
    expect(theme()).toBe('dark');
});
