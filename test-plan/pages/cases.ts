// The test cases of test-plan/pages/plan.md that no automated test covers, by their number.
// test-plan/run.sh starts the app and runs this.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {chromium} from '@playwright/test';
import type {FrameLocator, Locator, Page} from '@playwright/test';

import {ADDRESS, connect, FAKES, offScreen, openUi, TOKEN} from '../../e2e/helpers.ts';
import {
    Answer, checkInventory, Checks, out, readPlan, received, runPlan, standIn, startStandIn,
    unitTests
} from '../harness.ts';
import type {Case, Request, Routes, TestResult} from '../harness.ts';

type Args = Record<string, unknown>;

/** The controls by their name in the plan. A new look of a page changes only this list. */
const CONTROLS: Record<string, Record<string, string>> = {
    sonarr_interactive_search_ui: {grab: 'button.grab'},
    radarr_interactive_search_ui: {grab: 'button.grab'},
    tmdb_discover_ui: {
        'sort: soonest': '.sort-btn[data-sort$="date.asc"]',
        'sort: popular': '.sort-btn[data-sort="popularity.desc"]',
        'sort: top rated': '.sort-btn[data-sort="vote_average.desc"]',
        'sort: newest': '.sort-btn[data-sort$="date.desc"]',
        'lowest rating': '#f-rating-min',
        'highest rating': '#f-rating-max',
        year: '#f-year',
        language: '#f-lang',
        genres: '#f-genres-include',
        'genres to leave out': '#f-genres',
        'countries to leave out': '#f-excl-countries',
        providers: '#f-providers',
        apply: '#f-apply',
        'whole text': '.overview-more',
        ratings: '.btn-rt',
        request: 'button.req',
        'load more': '#load-more'
    },
    anilist_discover_ui: {
        'sort: trending': '.sort-btn:text-is("Trending")',
        'sort: popular': '.sort-btn:text-is("Popular")',
        'sort: best first': '.sort-btn[data-sort="score-desc"]',
        'sort: worst first': '.sort-btn[data-sort="score-asc"]',
        'sort: title': '.sort-btn[data-sort="title"]',
        'sort: most episodes': '.sort-btn[data-sort="ep-desc"]',
        'whole text': '.overview-more',
        request: 'button.req',
        'load more': '#load-more'
    },
    'sign-in': {
        'access token': 'input[name=token]', connect: 'button[type=submit]', 'try again': 'a'
    }
};
const USABLE = 'button, input:not([type=hidden]), select, textarea, a, [role=button], [tabindex]';
const TITLES = '.card .title';
const ACTIVE = '.sort-btn.active';

const TMDB = 'tmdb_discover_ui';
const ANILIST = 'anilist_discover_ui';
const RELEASES: [string, string, Args][] = [
    ['sonarr', 'sonarr_interactive_search_ui', {episodeId: 1}],
    ['radarr', 'radarr_interactive_search_ui', {movieId: 1}]
];
const FIXED_LISTS = [
    'trending', 'trending_day', 'trending_movies', 'trending_movies_day', 'trending_tv',
    'trending_tv_day', 'top_rated_movies', 'top_rated_tv'
];
const SORTED_LISTS = ['popular_movies', 'popular_tv', 'upcoming', 'airing_tv'];
const ANILIST_LISTS: Args[] = [
    {type: 'trending'}, {type: 'popular'}, {type: 'seasonal', season: 'SPRING', year: 2019},
    {type: 'search', query: 'made up'}
];

// ---- Made-up answers of the services ----

/** Longer than what a page shows at first. */
const LONG = 'A made-up story that goes on for a while. '.repeat(5);
const failed = (text = 'made-up fault'): Answer => new Answer(500, text);
const release = (guid: string, more: object = {}): object => ({
    guid, indexerId: 1, indexer: 'Index', title: `Release ${guid}`, size: 2_147_483_648,
    seeders: 12, releaseGroup: 'GRP', protocol: 'torrent',
    quality: {quality: {name: 'WEBDL-1080p'}}, ...more
});
const releases = (app: string, list: unknown, grab: unknown = {}): Routes => ({
    [`GET /${app}/api/v3/release`]: list, [`POST /${app}/api/v3/release`]: grab
});
const title = (id: number, more: object = {}): object => ({
    id, title: `Title ${id}`, name: `Title ${id}`, media_type: 'movie', release_date: '2024-05-01',
    first_air_date: '2024-05-01', overview: LONG, ...more
});
/** One title per page, with the number of the page, unless `results` says otherwise. */
const tmdb = (pages: number, results?: object[], more: Routes = {}): Routes => {
    const list = ({query}: Request): unknown => ({
        page: Number(query.page), total_pages: pages,
        results: results ?? [title(Number(query.page))]
    });
    const kinds = ['discover/movie', 'discover/tv', 'movie/top_rated', 'tv/top_rated',
        ...['all', 'movie', 'tv'].flatMap((k) => [`trending/${k}/week`, `trending/${k}/day`])];
    // The same as in e2e/fakes.ts: the app keeps them for a day.
    const genres = {genres: [{id: 1, name: 'Action'}]};
    const providers = {results: [
        {provider_id: 8, provider_name: 'Streamer One'},
        {provider_id: 9, provider_name: 'Streamer Two'}
    ]};
    return {
        ...Object.fromEntries(kinds.map((kind) => [`GET /tmdb/${kind}`, list])),
        'GET /tmdb/genre/movie/list': genres, 'GET /tmdb/genre/tv/list': genres,
        'GET /tmdb/watch/providers/movie': providers, 'GET /tmdb/watch/providers/tv': providers,
        'GET /seerr/api/v1/media': {results: []},
        'GET /seerr/api/v1/movie/1': {overview: 'The whole text'},
        'GET /seerr/api/v1/tv/1': {overview: 'The whole text', externalIds: {tvdbId: 5}},
        'GET /seerr/api/v1/tv/1/ratings': {criticsScore: 70},
        'POST /seerr/api/v1/request': {id: 1},
        ...more
    };
};
const anime = (id: number, more: object = {}): object => ({
    id, title: {romaji: `Anime ${id}`, english: null}, episodes: 12, status: 'RELEASING',
    genres: ['Drama'], averageScore: 70, description: LONG, season: 'SPRING',
    seasonYear: 2019, ...more
});
/** One anime per page, with the number of the page, unless `media` says otherwise. */
const anilist = (pages: number, media?: object[], more: Routes = {}): Routes => ({
    'POST /anilist': ({body}: Request) => {
        const {variables} = body as {variables: Args};
        if ('id' in variables) return {data: {Media: {description: 'The whole text'}}};
        const page = variables.page as number;
        return {data: {Page: {
            pageInfo: {hasNextPage: page < pages}, media: media ?? [anime(page)]
        }}};
    },
    'GET /seerr/api/v1/search': {results: [{id: 1, mediaType: 'tv'}]},
    'GET /seerr/api/v1/tv/1': {externalIds: {tvdbId: 5}},
    'POST /seerr/api/v1/request': {id: 1},
    ...more
});
/** Each page as a chat would show it: how to open it, and the services' answers. */
const PAGES: [string, string, Args, Routes][] = [
    ...RELEASES.map(([app, name, args]): [string, string, Args, Routes] => [
        `${app}-releases`, name, args, releases(app, [
            release('one'), release('two', {
                title: 'Made.Up.Title.With.A.Long.Name.S01E01.1080p.WEB-DL.DDP5.1.H.264-GROUP',
                releaseGroup: 'LongReleaseGroupName', indexer: 'SomeIndexerWithALongName (Torrent)',
                size: 64_424_509_440, seeders: 12_345
            }), release('three', {protocol: 'usenet', size: 734_003_200})
        ])
    ]),
    ['tmdb', TMDB, {type: 'popular_movies', genres: ['Action'], min_rating: 6}, tmdb(3, [
        title(1), title(2, {overview: 'A short text.'}),
        title(3, {title: 'A made-up title that is much too long to fit on one line of a phone'}),
        title(4), title(5)
    ], {'GET /seerr/api/v1/media': {results: [
        {tmdbId: 2, status: 5}, {tmdbId: 3, status: 4}, {tmdbId: 4, status: 3},
        {tmdbId: 5, status: 2}
    ]}})],
    ['anilist', ANILIST, {type: 'trending'}, anilist(3, [
        anime(1), anime(2, {
            title: {romaji: 'Tsukurareta Namae', english: 'A made-up English title that is long'},
            averageScore: 90, status: 'FINISHED', studios: {nodes: [{name: 'Made-up Studio'}]}
        }), anime(3, {averageScore: 40, description: 'A short text.'})
    ])]
];

/** The answers for all of them at once, so that they can be open at the same time. */
const ALL_ROUTES = Object.assign({}, ...PAGES.map(([, , , routes]) => routes)) as Routes;

// ---- The browser ----

const SIZES = {phone: {width: 390, height: 844}, desktop: {width: 1280, height: 800}};
type Size = keyof typeof SIZES;
const DOT = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEhgGAP+M3WQAAAABJRU5ErkJggg==',
    'base64'
);

const plan = readPlan(new URL('plan.md', import.meta.url));
const stop = await startStandIn();
const client = await connect();
const path = process.env.E2E_BROWSER ?? '';
const browser = await chromium.launch(path === '' ? {} : {executablePath: path});
mkdirSync(`${out}/screenshots`, {recursive: true});

/** An open page and what happened on it. */
interface View {
    page: Page;
    ui: FrameLocator;
    /** The tools that the page ran, as "name {arguments}". */
    calls: string[];
    /** Addresses outside this computer that it asked for. */
    outside: string[];
    /** The control with this name in the plan. */
    get: (name: string) => Locator;
}
interface Look {theme?: 'light' | 'dark'; browserTheme?: 'light' | 'dark'}
interface Tab {page: Page; outside: string[]}
/** What a test case gets, once for each size. `open` answers with `routes` from then on. */
interface Tools {
    c: Checks;
    size: Size;
    tab: (look?: Look) => Promise<Tab>;
    open: (name: string, args: Args, routes: Routes, look?: Look) => Promise<View>;
}

let addresses = 0;
/** Its own address for each client: the app limits registrations and failed logins per address. */
const nextAddress = (): string => `198.18.${++addresses >> 8}.${addresses & 255}`;

/** Runs a test case at one size, and looks for script errors in every page that it opens. */
const atSize = async (size: Size, run: (t: Tools) => Promise<unknown>): Promise<Checks> => {
    const c = new Checks();
    const closing: (() => Promise<void>)[] = [];
    const tab: Tools['tab'] = async ({browserTheme = 'light'} = {}) => {
        const context = await browser.newContext({
            viewport: SIZES[size], colorScheme: browserTheme,
            extraHTTPHeaders: {'X-Forwarded-For': nextAddress()}
        });
        context.setDefaultTimeout(3000);
        const outside: string[] = [];
        await context.route((url) => url.hostname !== '127.0.0.1', async (route) => {
            outside.push(route.request().url());
            await route.fulfill({contentType: 'image/png', body: DOT});
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (err) => { errors.push(err.message); });
        closing.push(async () => {
            c.equal('script errors', errors, []);
            c.equal('questions to other addresses', outside, []);
            await context.close();
        });
        return {page, outside};
    };
    const open: Tools['open'] = async (name, args, routes, look = {}) => {
        standIn(routes);
        const {page, outside} = await tab(look);
        const {ui, calls} = await openUi(page, client, name, args, look.theme);
        // Counts the answers. The chat app has passed one on when it is counted.
        await page.evaluate(`{
                const call = window.callTool;
                window.answered = 0;
                window.callTool = (...args) => call(...args).finally(() => {
                    setTimeout(() => { window.answered++; });
                });
            }`);
        // Something other than "Loading…" is there.
        await ui.locator('body:not(:empty):not(:has(> #loading))').waitFor();
        return {
            page, ui, calls, outside,
            get: (control) => ui.locator(CONTROLS[name]?.[control] ?? `no control ${control}`)
        };
    };
    try {
        await run({c, size, tab, open});
    } catch (err: unknown) {
        c.ok(false, String(err).split('\n').slice(0, 2).join(' '));
    }
    for (const close of closing) await close();
    return c;
};
const report = (c: Checks, size: Size, own: Checks): void => {
    c.count += own.count;
    c.failed.push(...own.failed.map((f) => `${size}: ${f}`));
};
const BOTH: Size[] = ['phone', 'desktop'];
/** Runs a test case at both sizes, one after the other: there is only one stand-in. */
const both = (run: (t: Tools) => Promise<unknown>): Case => async (c) => {
    for (const size of BOTH) report(c, size, await atSize(size, run));
    return BOTH.join(' and ');
};
/** The same at once. Only for a test case that needs the same answers all the time. */
const together = (run: (t: Tools) => Promise<unknown>): Case => async (c) => {
    const all = await Promise.all(BOTH.map((size) => atSize(size, run)));
    all.forEach((own, i) => { report(c, BOTH[i] ?? 'phone', own); });
    return BOTH.join(' and ');
};

/** Waits until it is as wanted, for a second at most, and checks it. */
const soon = async (
    c: Checks, what: string, get: () => Promise<unknown>, wanted: unknown
): Promise<void> => {
    let got = await get();
    for (let left = 10; left > 0 && JSON.stringify(got) !== JSON.stringify(wanted); left--) {
        await new Promise((next) => { setTimeout(next, 100); });
        got = await get();
    }
    c.equal(what, got, wanted);
};
const shows = async (c: Checks, view: View, text: string): Promise<void> => {
    const found = await view.ui.getByText(text).first().waitFor({timeout: 1000})
        .then(() => true, () => false);
    c.ok(found, `"${text}" is not on the page`);
};
/** The arguments of the last call, which must be of this tool. */
const last = (c: Checks, {calls}: View, tool: string): Args => {
    const [, name = '', args = '{}'] = /^(\w+) (.*)$/s.exec(calls.at(-1) ?? '') ?? [];
    c.equal('the tool that the page ran', name, tool);
    return JSON.parse(args) as Args;
};
const titles = (view: View): Promise<string[]> => view.ui.locator(TITLES).allTextContents();
/** Clicks, and waits until the page has got the answer to one more call and has shown it. */
const clickAndLoad = async (view: View, control: string): Promise<void> => {
    const count = await view.page.evaluate<number>('answered');
    await view.get(control).click();
    await view.page.waitForFunction(`answered > ${count}`);
    await view.ui.locator('body').evaluate('new Promise((done) => { setTimeout(done, 50); })');
};
const background = (view: View): Promise<string> =>
    view.ui.locator('body').evaluate('getComputedStyle(document.body).backgroundColor');
const LIGHT = 'rgb(255, 255, 255)';
const DARK = 'rgb(26, 26, 26)';
const sideways = (view: View): Promise<boolean> =>
    view.ui.locator('html').evaluate('document.documentElement.scrollWidth > innerWidth');

/** A failure that the page shows: any text that says so. */
const SAYS_FAILED = /fail|error|fault|try again|retry|couldn.t/i;

/** Clicks a control that fails, then again when the service works. */
const failsThenWorks = async (
    c: Checks, view: View, control: string, bad: Routes, good: Routes, works: () => Promise<void>
): Promise<void> => {
    const before = await titles(view);
    standIn(bad);
    await clickAndLoad(view, control);
    c.ok(SAYS_FAILED.test(await view.ui.locator('body').innerText()),
        `${control}: the page doesn't say that it failed`);
    c.equal('titles after it failed', await titles(view), before);
    standIn(good);
    await view.get(control).first().click();
    await works();
};
/** Requests a title that is refused twice and then works. */
const refusedTwice = async (
    c: Checks, open: Tools['open'], name: string, args: Args, routes: (more: Routes) => Routes
): Promise<void> => {
    const post = 'POST /seerr/api/v1/request';
    const view = await open(name, args, routes({[post]: failed('First reason')}));
    const text = (): Promise<string> => view.ui.locator('.card').first().innerText();
    await clickAndLoad(view, 'request');
    c.ok((await text()).includes('First reason'), 'the first reason is not on the page');
    standIn(routes({[post]: failed('Second reason')}));
    await clickAndLoad(view, 'request');
    c.ok((await text()).includes('Second reason'), 'the second reason is not on the page');
    c.ok(!(await text()).includes('First reason'), 'the first reason is still there');
    standIn(routes({}));
    await clickAndLoad(view, 'request');
    c.ok((await text()).includes('Requested') && !(await text()).includes('reason'),
        `after it worked: ${await text()}`);
};
const once = async (c: Checks, view: View, control: string, route: string): Promise<void> => {
    // Not dblclick(): the button gets smaller at the first click, so the second could miss it.
    await view.get(control).first().evaluate((button: {click: () => void}) => {
        button.click();
        button.click();
    });
    await view.page.waitForTimeout(500);
    c.equal(`number of ${route}`,
        received().filter((r) => `${r.method} ${r.path}` === route).length, 1);
};
/** The picture of the first card, the placeholder of the second, and what the chat app allows. */
const pictures = async (c: Checks, view: View, tool: string, address: string): Promise<void> => {
    const cards = view.ui.locator('.card');
    await cards.first().locator('img').scrollIntoViewIfNeeded();
    await soon(c, 'pictures', () => Promise.resolve(view.outside), [address]);
    // Checked, so the check at the end finds only what comes on top.
    view.outside.splice(0, 1);
    c.equal('pictures of the title without one', await cards.nth(1).locator('img').count(), 0);
    const {tools} = await client.listTools();
    const {resourceUri: uri} = tools.find((t) => t.name === tool)?._meta?.ui as
        {resourceUri: string};
    const {contents} = await client.readResource({uri});
    const domains = (contents[0]?._meta?.ui as {csp?: {resourceDomains?: string[]}} | undefined)
        ?.csp?.resourceDomains;
    c.equal('addresses that the chat app allows', domains, [new URL(address).origin]);
};

// ---- Sign-in ----

const VERIFIER = 'made-up-verifier-made-up-verifier-made-up-verifier';
/** The address where a new app sends its user to sign in. */
const signInAddress = async (callback = `${FAKES}/callback`): Promise<string> => {
    const res = await fetch(`${ADDRESS}/register`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': nextAddress()
        },
        body: JSON.stringify({redirect_uris: [callback], client_name: 'made up'})
    });
    const {client_id: id} = await res.json() as {client_id: string};
    const query = new URLSearchParams({
        client_id: id, redirect_uri: callback, response_type: 'code', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(VERIFIER).digest('base64url')
    });
    return `${ADDRESS}/authorize?${query.toString()}`;
};
const signInControl = (page: Page, name: string): Locator =>
    page.locator(CONTROLS['sign-in']?.[name] ?? '');

// ---- The test cases ----

/** A field of the TMDB page: what to type, and the argument that it becomes. */
const FIELDS: [string, string, string, unknown][] = [
    ['lowest rating', '6.5', 'min_rating', 6.5],
    ['highest rating', '9', 'max_rating', 9],
    ['year', '2020', 'year', 2020],
    ['language', 'ja', 'original_language', 'ja'],
    ['genres', 'Action', 'genres', ['Action']],
    ['genres to leave out', 'Action', 'exclude_genres', ['Action']],
    ['countries to leave out', 'JP', 'exclude_countries', ['JP']],
    ['providers', 'Streamer One', 'watch_providers', ['Streamer One']]
];

const cases: Record<string, Case> = {
    'TC-01': async (c) => {
        // Not `both`: the controls are the same at every size.
        const seen = new Map(Object.keys(CONTROLS).map((name) => [name, new Set<string>()]));
        const collect = async (name: string, ui: Page | FrameLocator): Promise<void> => {
            const known = Object.entries(CONTROLS[name] ?? {});
            let matched = 0;
            for (const [control, selector] of known) {
                const count = await ui.locator(selector).count();
                if (count > 0) seen.get(name)?.add(control);
                matched += count;
            }
            c.equal(`${name}: controls on the page, and the ones that the list knows`,
                await ui.locator(USABLE).count(), matched);
        };
        report(c, 'phone', await atSize('phone', async ({open, tab}) => {
            const pages: [string, Args][] = [
                ...RELEASES.map(([, name, args]): [string, Args] => [name, args]),
                ...[...FIXED_LISTS, ...SORTED_LISTS].map((type): [string, Args] => [TMDB, {type}]),
                ...ANILIST_LISTS.map((args): [string, Args] => [ANILIST, args])
            ];
            await Promise.all(pages.map(async ([name, args]) =>
                collect(name, (await open(name, args, ALL_ROUTES)).ui)));
            const {page} = await tab();
            await page.goto(await signInAddress());
            await collect('sign-in', page);
            await signInControl(page, 'access token').fill('wrong');
            await signInControl(page, 'connect').click();
            await page.getByText('Invalid token').waitFor();
            await collect('sign-in', page);
        }));
        const count = checkInventory(c, plan,
            new Map([...seen].map(([name, controls]) => [name, [...controls]])));
        return `${seen.size} pages, ${count} controls`;
    },
    'TC-03': together(async ({c, size, open}) => {
        await Promise.all(PAGES.map(async ([file, name, args]) => {
            for (const theme of ['light', 'dark'] as const) {
                const view = await open(name, args, ALL_ROUTES, {theme, browserTheme: theme});
                await view.page.screenshot({path: `${out}/screenshots/tc-03-${file}-${size}-${theme}.png`});
                c.equal(`${file} ${theme}: background`,
                    await background(view), theme === 'dark' ? DARK : LIGHT);
                c.equal(`${file} ${theme}: scrolls sideways`, await sideways(view), false);
                c.equal(`${file} ${theme}: controls off the screen`,
                    await offScreen(view.page, view.ui), []);
            }
        }));
    }),
    'TC-04': together(async ({c, open}) => {
        await Promise.all(PAGES.map(async ([file, name, args]) => {
            const view = await open(name, args, ALL_ROUTES, {theme: 'dark'});
            await soon(c, `${file}: background`, () => background(view), DARK);
        }));
    }),
    'TC-05': together(async ({c, open}) => {
        await Promise.all(PAGES.map(async ([file, name, args]) => {
            const view = await open(name, args, ALL_ROUTES);
            for (const [theme, color] of [['dark', DARK], ['light', LIGHT]]) {
                await view.page.evaluate(`document.querySelector('iframe').contentWindow.postMessage({
                    jsonrpc: '2.0', method: 'ui/notifications/host-context-changed',
                    params: {theme: '${theme}'}
                }, '*')`);
                await soon(c, `${file} ${theme}: background`, () => background(view), color);
            }
        }));
    }),
    'TC-06': both(async ({c, open}) => {
        const fault = failed('<b>made-up</b> fault');
        const broken: [string, Args, Routes][] = [
            ...RELEASES.map(([app, name, args]): [string, Args, Routes] =>
                [name, args, releases(app, fault)]),
            [TMDB, {type: 'popular_movies'}, {'GET /tmdb/discover/movie': fault}],
            [ANILIST, {type: 'trending'}, {'POST /anilist': fault}]
        ];
        for (const [name, args, routes] of broken) {
            await shows(c, await open(name, args, routes), '500: <b>made-up</b> fault');
        }
    }),
    'TC-07': both(async ({c, open}) => {
        const nothing: [string, Args, Routes][] = [
            ...RELEASES.map(([app, name, args]): [string, Args, Routes] =>
                [name, args, releases(app, [])]),
            [TMDB, {type: 'popular_movies'}, tmdb(1, [])],
            [TMDB, {type: 'trending'}, tmdb(1, [])],
            [ANILIST, {type: 'search', query: 'x'}, anilist(1, [])]
        ];
        for (const [name, args, routes] of nothing) {
            const {ui} = await open(name, args, routes);
            const text = (await ui.locator('body').innerText()).trim();
            c.ok(/\b(no|nothing|not)\b/i.test(text),
                `${name} ${JSON.stringify(args)}: says only ${JSON.stringify(text)}`);
        }
    }),

    'TC-11': both(async ({c, open}) => {
        for (const [app, name, args] of RELEASES) {
            const list = [release('one'), release('two')];
            const view = await open(name, args, releases(app, list, failed()));
            const rows = view.ui.locator('tbody tr');
            await rows.first().locator(CONTROLS[name]?.grab ?? '').click();
            await soon(c, `${app}: the row says so`,
                async () => (await rows.first().innerText()).includes('made-up fault'), true);
            c.ok(!(await rows.nth(1).innerText()).includes('fault'), `${app}: the other row, too`);
        }
    }),
    'TC-12': both(async ({c, open}) => {
        for (const [app, name, args] of RELEASES) {
            const view = await open(name, args, releases(app, [release('one')], failed()));
            await clickAndLoad(view, 'grab');
            standIn(releases(app, [], {}));
            const again = await view.get('grab').count();
            c.equal(`${app}: grab buttons after it failed`, again, 1);
            if (again === 0) continue;
            await view.get('grab').click();
            await shows(c, view, 'Grabbed');
        }
    }),
    'TC-13': both(async ({c, open}) => {
        for (const [app, name, args] of RELEASES) {
            const view = await open(name, args, releases(app, [release('one')]));
            await once(c, view, 'grab', `POST /${app}/api/v3/release`);
        }
    }),

    'TC-21': together(async ({c, open}) => {
        for (const [type, date] of [
            ['popular_movies', 'primary_release_date'], ['popular_tv', 'first_air_date']
        ]) {
            const view = await open(TMDB, {type}, tmdb(1));
            for (const [control, order] of [
                ['sort: top rated', 'vote_average.desc'], ['sort: newest', `${date}.desc`]
            ] as const) {
                await clickAndLoad(view, control);
                c.equal(`${type} ${control}`, last(c, view, 'tmdb_discover_page'),
                    {type, page: 1, sort_by: order});
                c.equal('marked', await view.ui.locator(ACTIVE).allTextContents(),
                    await view.get(control).allTextContents());
            }
        }
    }),
    'TC-22': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
        await view.get('sort: popular').click();
        await view.page.waitForTimeout(300);
        c.equal('calls', view.calls, []);
    }),
    'TC-24': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'upcoming'}, tmdb(1));
        standIn(tmdb(1, [], {'GET /tmdb/discover/movie': failed()}));
        await view.get('sort: popular').click();
        await shows(c, view, 'made-up fault');
        standIn(tmdb(1));
        await view.get('sort: popular').click();
        await soon(c, 'titles', () => titles(view), ['Title 1']);
    }),
    'TC-25': together(async ({c, open}) => {
        await Promise.all(FIELDS.map(async ([control, typed, name, value]) => {
            const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
            await view.get(control).fill(typed);
            await clickAndLoad(view, 'apply');
            c.equal(control, last(c, view, 'tmdb_discover_page'),
                {type: 'popular_movies', page: 1, [name]: value});
            await soon(c, `${control}: titles`, () => titles(view), ['Title 1']);
        }));
    }),
    'TC-26': together(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
        for (const [control, typed, , value] of FIELDS) {
            await view.get(control).fill(Array.isArray(value) ? ` ${typed} , , ${typed},` : typed);
        }
        await clickAndLoad(view, 'apply');
        const twice = FIELDS.map(([, , name, value]) =>
            [name, Array.isArray(value) ? [...value as unknown[], ...value as unknown[]] : value]);
        c.equal('all', last(c, view, 'tmdb_discover_page'),
            {type: 'popular_movies', page: 1, ...Object.fromEntries(twice) as Args});
        for (const [control] of FIELDS) await view.get(control).fill('');
        await clickAndLoad(view, 'apply');
        c.equal('none', last(c, view, 'tmdb_discover_page'), {type: 'popular_movies', page: 1});
    }),
    'TC-27': together(async ({c, open}) => {
        const filters = Object.fromEntries(FIELDS.map(([, , name, value]) => [name, value]));
        const args = {type: 'popular_movies', ...filters, runtime_gte: 80};
        const view = await open(TMDB, args, tmdb(1));
        for (const [control, typed] of FIELDS) {
            c.equal(control, await view.get(control).inputValue(), typed);
        }
        await clickAndLoad(view, 'apply');
        c.equal('kept', last(c, view, 'tmdb_discover_page'), {...args, page: 1});
        const odd = '"><b id="injected">';
        const other = await open(TMDB,
            {type: 'popular_movies', original_language: odd, exclude_countries: [odd]}, tmdb(1));
        c.equal('language', await other.get('language').inputValue(), odd);
        c.equal('countries', await other.get('countries to leave out').inputValue(), odd);
        c.equal('tags from a filter', await other.ui.locator('#injected').count(), 0);
    }),
    'TC-28': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
        await view.get('providers').fill('Streamer Won');
        await clickAndLoad(view, 'apply');
        await shows(c, view, '"Streamer Won". Valid: Streamer One, Streamer Two');
        c.equal('field', await view.get('providers').inputValue(), 'Streamer Won');
        await view.get('providers').fill('Streamer One');
        await clickAndLoad(view, 'apply');
        await soon(c, 'titles', () => titles(view), ['Title 1']);
    }),
    'TC-29': both(async ({c, open}) => {
        for (const [control, typed, name] of [
            ['lowest rating', '11', 'min_rating'], ['highest rating', '-1', 'max_rating']
        ] as const) {
            const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
            await view.get(control).fill(typed);
            await view.get('apply').click();
            await view.page.waitForTimeout(300);
            c.ok(!(view.calls.at(-1) ?? '').includes(`"${name}"`), `${control} ${typed} is sent`);
        }
    }),
    'TC-30': together(async ({c, open}) => {
        const fields = FIELDS.map(([control]) => control);
        const orders = ['sort: popular', 'sort: top rated', 'sort: newest'];
        await Promise.all([...FIXED_LISTS, ...SORTED_LISTS].map(async (type) => {
            const {get} = await open(TMDB, {type}, tmdb(1));
            const wanted = SORTED_LISTS.includes(type) ? 1 : 0;
            for (const control of [...fields, ...orders, 'apply']) {
                c.equal(`${type}: ${control}`, await get(control).count(), wanted);
            }
            c.equal(`${type}: soonest`, await get('sort: soonest').count(), type === 'upcoming' ? 1 : 0);
        }));
    }),
    'TC-32': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
        await failsThenWorks(c, view, 'whole text',
            tmdb(1, undefined, {'GET /seerr/api/v1/movie/1': failed()}), tmdb(1),
            () => shows(c, view, 'The whole text'));
    }),
    'TC-33': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_tv'}, tmdb(1));
        for (const [control, tool] of [
            ['whole text', 'seerr_get_overview'], ['ratings', 'seerr_get_ratings'],
            ['request', 'seerr_request']
        ] as const) {
            await clickAndLoad(view, control);
            c.equal(control, last(c, view, tool), {tmdbId: 1, mediaType: 'tv'});
        }
        await shows(c, view, 'Requested');
    }),
    'TC-36': both(async ({c, open}) => {
        await refusedTwice(c, open, TMDB, {type: 'popular_movies'}, (more) => tmdb(1, undefined, more));
    }),
    'TC-37': together(async ({c, open}) => {
        const statuses = [undefined, 1, 2, 3, 4, 5];
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1, statuses.map((_, i) => title(i + 1)), {
            'GET /seerr/api/v1/media': {results: statuses.flatMap((status, i) =>
                status === undefined ? [] : [{tmdbId: i + 1, status}])}
        }));
        const cards = await view.ui.locator('.card').all();
        const has = await Promise.all(cards.map((card) =>
            card.locator(CONTROLS[TMDB]?.request ?? '').count()));
        c.equal('request for none, unknown, pending, processing, partial, available',
            has, [1, 1, 0, 0, 1, 0]);
    }),
    'TC-38': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(1));
        await once(c, view, 'request', 'POST /seerr/api/v1/request');
    }),
    'TC-40': both(async ({c, open}) => {
        const opened = {type: 'popular_movies', year: 2020};
        const view = await open(TMDB, {...opened, page: 2}, tmdb(4));
        await clickAndLoad(view, 'load more');
        c.equal('after page 2', last(c, view, 'tmdb_discover_page'), {...opened, page: 3});
        await clickAndLoad(view, 'sort: top rated');
        const sorted = {...opened, sort_by: 'vote_average.desc'};
        for (const page of [2, 3, 4]) {
            await clickAndLoad(view, 'load more');
            c.equal(`page ${page}`, last(c, view, 'tmdb_discover_page'), {...sorted, page});
        }
        c.equal('titles', await titles(view), ['Title 1', 'Title 2', 'Title 3', 'Title 4']);
        c.equal('load more on the last page', await view.get('load more').count(), 0);
    }),
    'TC-41': together(async ({c, open}) => {
        const view = await open(TMDB, {type: 'upcoming'},
            tmdb(1, [title(1, {release_date: ''}), title(2, {release_date: undefined, first_air_date: undefined})]));
        for (const text of await view.ui.locator('.card .meta').allTextContents()) {
            c.ok(!/null|NaN|undefined|\d/.test(text), `shows "${text}"`);
        }
    }),
    'TC-42': together(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'},
            tmdb(1, [title(1, {poster_path: '/made-up.jpg'}), title(2)]));
        await pictures(c, view, TMDB, 'https://image.tmdb.org/t/p/w342/made-up.jpg');
    }),
    'TC-43': both(async ({c, open}) => {
        const view = await open(TMDB, {type: 'popular_movies'}, tmdb(2));
        await failsThenWorks(c, view, 'load more',
            {'GET /tmdb/discover/movie': failed(), 'GET /seerr/api/v1/media': {results: []}}, tmdb(2),
            () => soon(c, 'titles', () => titles(view), ['Title 1', 'Title 2']));
    }),

    'TC-51': together(async ({c, open}) => {
        const orders = {
            'sort: best first': 'score-desc', 'sort: worst first': 'score-asc',
            'sort: title': 'title', 'sort: most episodes': 'ep-desc'
        };
        const own: Record<string, string> = {trending: 'sort: trending', popular: 'sort: popular'};
        await Promise.all(ANILIST_LISTS.map(async (args) => {
            const view = await open(ANILIST, args, anilist(1));
            const first = own[args.type as string] ?? 'sort: best first';
            const marked = async (control: string): Promise<void> => {
                c.equal(`${args.type as string}: marked`,
                    await view.ui.locator(ACTIVE).allTextContents(),
                    await view.get(control).allTextContents());
            };
            await marked(first);
            const others = Object.entries(orders).filter(([control]) => control !== first);
            const back: [string, string] =
                [first, args.type as string in own ? 'default' : 'score-desc'];
            for (const [control, sort] of [...others, back]) {
                await clickAndLoad(view, control);
                c.equal(`${args.type as string} ${control}`, last(c, view, 'anilist_ui_page'),
                    {type: args.type, page: 1, sort, ...args});
                await marked(control);
            }
        }));
    }),
    'TC-52': both(async ({c, open}) => {
        const view = await open(ANILIST, {type: 'trending'}, anilist(1));
        await view.get('sort: trending').click();
        await view.page.waitForTimeout(300);
        c.equal('calls', view.calls, []);
    }),
    'TC-53': both(async ({c, open}) => {
        const view = await open(ANILIST, {type: 'trending'}, anilist(1));
        standIn({'POST /anilist': failed()});
        await view.get('sort: title').click();
        await shows(c, view, 'made-up fault');
        standIn(anilist(1));
        await view.get('sort: title').click();
        await soon(c, 'titles', () => titles(view), ['Anime 1']);
    }),
    'TC-54': both(async ({c, open}) => {
        const answers: Record<string, object> = {
            TRENDING_DESC: anime(1), SCORE: anime(2), TITLE_ROMAJI: anime(3)
        };
        const view = await open(ANILIST, {type: 'trending'}, {
            'POST /anilist': ({body}: Request) => {
                const [sort = ''] = (body as {variables: {sort: string[]}}).variables.sort;
                return {data: {Page: {pageInfo: {hasNextPage: true}, media: [answers[sort]]}}};
            }
        });
        // Holds every answer back but the one for the last order.
        await view.page.evaluate(`{
            const call = window.callTool;
            const held = new Promise((done) => { window.release = done; });
            window.callTool = async (name, args) => {
                const answer = await call(name, args);
                if (args.sort !== 'title') await held;
                return answer;
            };
        }`);
        await view.get('load more').click();
        await view.get('sort: worst first').click();
        await view.get('sort: title').click();
        await soon(c, 'titles', () => titles(view), ['Anime 3']);
        await view.page.evaluate('release()');
        await view.page.waitForTimeout(500);
        c.equal('titles after the late answers', await titles(view), ['Anime 3']);
    }),
    'TC-56': both(async ({c, open}) => {
        const view = await open(ANILIST, {type: 'trending'}, anilist(1));
        await failsThenWorks(c, view, 'whole text', {'POST /anilist': failed()}, anilist(1),
            () => shows(c, view, 'The whole text'));
    }),
    'TC-57': both(async ({c, open}) => {
        const names = {romaji: 'Tsukurareta Namae', english: 'A made-up title'};
        const view = await open(ANILIST, {type: 'trending'}, anilist(1, [anime(1, {title: names})]));
        await clickAndLoad(view, 'request');
        c.equal('titles sent', last(c, view, 'seerr_request_by_title'),
            {title: names.romaji, altTitle: names.english});
        await shows(c, view, 'Requested');
    }),
    'TC-58': both(async ({c, open}) => {
        await refusedTwice(c, open, ANILIST, {type: 'trending'}, (more) => anilist(1, undefined, more));
    }),
    'TC-59': both(async ({c, open}) => {
        const view = await open(ANILIST, {type: 'trending'}, anilist(1));
        await once(c, view, 'request', 'POST /seerr/api/v1/request');
    }),
    'TC-60': both(async ({c, open}) => {
        const args = {type: 'seasonal', season: 'SPRING', year: 2019};
        const view = await open(ANILIST, {...args, page: 2}, anilist(3));
        await clickAndLoad(view, 'load more');
        c.equal('page 3', last(c, view, 'anilist_ui_page'),
            {type: 'seasonal', page: 3, sort: 'score-desc', season: 'SPRING', year: 2019});
        c.equal('titles', await titles(view), ['Anime 2', 'Anime 3']);
        c.equal('load more on the last page', await view.get('load more').count(), 0);
    }),
    'TC-61': both(async ({c, open}) => {
        const view = await open(ANILIST, {type: 'trending'}, anilist(2));
        await failsThenWorks(c, view, 'load more', {'POST /anilist': failed()}, anilist(2),
            () => soon(c, 'titles', () => titles(view), ['Anime 1', 'Anime 2']));
    }),
    'TC-62': together(async ({c, open}) => {
        const large = 'https://s4.anilist.co/made-up.jpg';
        const view = await open(ANILIST, {type: 'trending'},
            anilist(1, [anime(1, {coverImage: {large}}), anime(2)]));
        await pictures(c, view, ANILIST, large);
    }),

    'TC-72': both(async ({c, tab}) => {
        const {page} = await tab();
        await page.goto(await signInAddress());
        const sent: string[] = [];
        page.on('request', (r) => { sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
        await signInControl(page, 'connect').click();
        await page.waitForTimeout(300);
        c.equal('sent', sent, []);
    }),
    'TC-73': both(async ({c, tab}) => {
        const {page} = await tab();
        const address = await signInAddress();
        await page.goto(address);
        await signInControl(page, 'access token').fill('wrong');
        await signInControl(page, 'connect').click();
        await signInControl(page, 'try again').click();
        await signInControl(page, 'access token').waitFor();
        c.equal('address', page.url(), address);
        await signInControl(page, 'access token').fill(TOKEN);
        await signInControl(page, 'connect').click();
        await page.waitForURL(`${FAKES}/callback?**`);
        c.ok(new URL(page.url()).searchParams.has('code'), 'no code');
    }),
    'TC-74': both(async ({c, size, tab}) => {
        const {page} = await tab();
        const look = async (name: string): Promise<void> => {
            await page.screenshot({path: `${out}/screenshots/tc-74-${name}-${size}.png`});
            c.equal(`${name}: scrolls sideways`, await page.evaluate(
                'document.documentElement.scrollWidth > innerWidth'), false);
        };
        await page.goto(await signInAddress());
        await look('sign-in');
        await signInControl(page, 'access token').fill('wrong');
        await signInControl(page, 'connect').click();
        await page.getByText('Invalid token').waitFor();
        await look('wrong-token');
        const long = `https://${'made-up.'.repeat(20)}example.com/callback`;
        await page.goto(await signInAddress(long));
        await look('long-address');
        c.ok((await page.locator('body').innerText()).includes(new URL(long).host),
            'the return address is not on the page');
    }),
    'TC-75': together(async ({c, tab}) => {
        const {page} = await tab();
        await page.goto(await signInAddress());
        // The same page in another window signs in first.
        const login = await page.locator('input[name=login]').inputValue();
        const first = await fetch(`${ADDRESS}/oauth/submit`, {
            method: 'POST', body: new URLSearchParams({login, token: TOKEN}), redirect: 'manual'
        });
        c.equal('the first time', first.status, 302);
        await signInControl(page, 'access token').fill(TOKEN);
        await signInControl(page, 'connect').click();
        const told = await page.getByText('Start again from the app').waitFor()
            .then(() => true, () => false);
        c.ok(told, 'the page doesn\'t say to start again');
        c.equal('address', page.url(), `${ADDRESS}/oauth/submit`);
    })
};

// ---- The end-to-end tests that the plan names ----

interface Suite {
    title: string;
    file: string;
    specs: {title: string; ok: boolean}[];
    suites?: Suite[];
}
/** Runs them against the same app. Without routes, the stand-in passes everything on to theirs. */
const endToEndTests = async (): Promise<TestResult[]> => {
    const file = resolve(out, 'end-to-end-tests.json');
    const tests = spawn(process.execPath, [
        'node_modules/@playwright/test/cli.js', 'test', '-c', 'e2e/playwright.config.ts',
        '--project=suite', '--workers=4', '--reporter=json', `--output=${resolve(out, 'end-to-end')}`
    ], {env: {...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: file}, stdio: 'ignore'});
    await new Promise((done) => { tests.once('close', done); });
    const {suites} = JSON.parse(readFileSync(file, 'utf-8')) as {suites: Suite[]};
    const flat = (suite: Suite, before: string): TestResult[] => [
        ...suite.specs.map((s) =>
            ({file: `e2e/${suite.file}`, name: `${before}${s.title}`, passed: s.ok})),
        ...(suite.suites ?? []).flatMap((s) => flat(s, `${before}${s.title} `))
    ];
    return suites.flatMap((s) => flat(s, ''));
};

standIn({});
const results = [...unitTests(), ...await endToEndTests()];
await runPlan(plan, cases, results);
await browser.close();
await client.close();
stop();
