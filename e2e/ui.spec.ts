import type {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {expect, test} from '@playwright/test';

import {connect, offScreen, openUi, received} from './helpers.ts';

let client: Client;
test.beforeEach(async ({page}) => {
    client = await connect();
    page.on('pageerror', (error) => { throw error; });
});

const red = 'rgb(220, 38, 38)';   // --error in the pages
const sizes = {phone: {width: 390, height: 844}, desktop: {width: 1280, height: 800}};
/** Every page, with a button that is there when it has loaded. */
const pages = [
    ['sonarr_interactive_search_ui', {episodeId: 1}, 'Grab'],
    ['radarr_interactive_search_ui', {movieId: 1}, 'Grab'],
    ['tmdb_discover_ui', {type: 'popular_movies'}, 'Request'],
    ['anilist_discover_ui', {type: 'trending'}, 'Request']
] as const;

test('every page opens in the chat app\'s theme, not in the device\'s', async ({context}) => {
    // In one test, with one sign-in: the app allows 50 in 15 minutes.
    for (const [name, args, first] of pages) {
        for (const [chat, device, background] of [
            ['dark', 'light', 'rgb(26, 26, 26)'], ['light', 'dark', 'rgb(255, 255, 255)']
        ] as const) {
            const page = await context.newPage();
            page.on('pageerror', (error) => { throw error; });   // the one above is for another page
            await page.emulateMedia({colorScheme: device});
            const {ui} = await openUi(page, client, name, args, chat);
            await expect(ui.getByRole('button', {name: first}).first()).toBeAttached();
            await expect(ui.locator('body'), `${name} in a ${chat} chat app`)
                .toHaveCSS('background-color', background);
            await page.close();
        }
    }
});

for (const [size, viewport] of Object.entries(sizes)) test.describe(size, () => {
    test.use({viewport});

    for (const [app, args] of [['sonarr', {episodeId: 1}], ['radarr', {movieId: 1}]] as const) {
        test(`${app} releases: grab one, and see when it fails`, async ({page}) => {
            const {ui, calls} = await openUi(page, client, `${app}_interactive_search_ui`, args);
            await expect(ui.getByText('3 releases')).toBeVisible();
            const row = (text: string) => ui.getByRole('row').filter({hasText: text});
            await expect(row('Release good')).toContainText('2.00 GB');
            await expect(row('Release hidden')).toHaveCount(0);
            await expect(row('<img src=x')).toContainText('NZB');   // a title is text, never markup

            await row('Release good').getByRole('button', {name: 'Grab'}).click();
            await expect(row('Release good')).toContainText('Grabbed');
            // The stand-ins are shared with the other width, so this page's own calls count too.
            expect(calls).toContain(`${app}_grab_release {"guid":"good","indexerId":1}`);
            expect(await received()).toContain(`POST /${app}/api/v3/release {"guid":"good","indexerId":1}`);

            await row('Release refused').getByRole('button', {name: 'Grab'}).click();
            await expect(row('Release refused')).toContainText('Release is gone');
            await expect(row('Release refused')).not.toContainText('Grabbed');
            // Again, and the service itself refuses again.
            await row('Release refused').getByRole('button', {name: 'Grab'}).click();
            const refused = `${app}_grab_release {"guid":"refused","indexerId":1}`;
            await expect.poll(() => calls.filter((c) => c === refused)).toHaveLength(2);
            await expect(row('Release refused')).toContainText('Release is gone');
            await expect(row('Release refused').getByRole('button', {name: 'Grab'})).toBeEnabled();
        });

        test(`${app} releases: grab again after it failed`, async ({page}) => {
            const {ui, calls} = await openUi(page, client, `${app}_interactive_search_ui`, args);
            const row = ui.getByRole('row').filter({hasText: 'Release good'});
            const grab = row.getByRole('button', {name: 'Grab'});
            const reason = row.locator('.grab-err');
            await expect(grab).toBeVisible();
            // Only the first two answers are failures, with a word that is wider than a phone.
            await page.evaluate(`{
                const call = window.callTool;
                let tries = 0;
                window.callTool = async (name, args) => {
                    const answer = await call(name, args);
                    tries += 1;
                    if (tries > 2) return answer;
                    const text = 'Failure ' + tries + ' <b>' + 'x'.repeat(200);
                    return {isError: true, content: [{type: 'text', text}]};
                };
            }`);
            await grab.click();
            await expect(reason).toContainText('Failure 1 <b>xxx');
            await grab.click();
            await expect(reason).toHaveText(/^Failure 2 /);   // the only one: the first is gone
            await expect(reason).toHaveCSS('color', red);
            const theme = (name: string) =>
                ui.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, name);
            await theme('dark');
            await expect(reason).toHaveCSS('color', 'rgb(252, 165, 165)');
            await theme('light');
            const right = async (): Promise<number> => {
                const box = await reason.boundingBox();
                return box ? box.x + box.width : Infinity;
            };
            for (const width of size === 'phone' ? [390, 320, 681] : [viewport.width]) {
                await page.setViewportSize({width, height: 844});
                // The iframe can get its new width a little later than the page.
                await expect.poll(() => ui.locator('html').evaluate('innerWidth')).toBe(width);
                expect(await offScreen(page, ui), `at ${width} px`).toEqual([]);
                expect(await right(), `at ${width} px`).toBeLessThanOrEqual(width);
                expect(await reason.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
            }

            await grab.click();
            await expect(row).toContainText('Grabbed');
            await expect(reason).toHaveCount(0);
            const asked = `${app}_grab_release {"guid":"good","indexerId":1}`;
            expect(calls).toEqual([asked, asked, asked]);
        });
    }

    test('TMDB: look closer, request, filter and page', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'tmdb_discover_ui', {type: 'popular_movies'});
        const card = (title: string) => ui.locator('.card').filter({hasText: title});
        await expect(ui.locator('.card')).toHaveCount(3);
        await expect(card('Movie 11')).toContainText('Available');
        await expect(card('Movie 11').getByRole('button', {name: 'Request'})).toHaveCount(0);

        await card('Movie 10').getByRole('button', {name: '···'}).click();
        await expect(card('Movie 10').locator('.overview')).toHaveText('The "whole" story');
        await card('Movie 10').getByRole('button', {name: 'Ratings'}).click();
        await expect(card('Movie 10')).toContainText('91%');
        await card('Movie 10').getByRole('button', {name: 'Request'}).click();
        await expect(card('Movie 10')).toContainText('Requested');
        expect(calls).toContain('seerr_request {"tmdbId":10,"mediaType":"movie"}');

        await card('Movie 11').getByRole('button', {name: 'Ratings'}).click();
        await expect(card('Movie 11')).toContainText('No ratings');
        await expect(card('Movie 11').getByRole('button', {name: 'Ratings'})).toHaveCount(0);
        await expect(card('Movie 11').getByText('No ratings')).not.toHaveCSS('color', red);
        await expect(card('<b>Bold</b>')).toContainText('Partial');
        const retry = card('<b>Bold</b>').getByRole('button', {name: 'Ratings failed. Retry'});
        const asked = () => calls.filter((c) => c === 'seerr_get_ratings {"tmdbId":12,"mediaType":"movie"}');
        await card('<b>Bold</b>').getByRole('button', {name: 'Ratings'}).click();
        await expect(retry).toBeEnabled();
        await expect(retry).toHaveCSS('color', red);
        const theme = (name: string) =>
            ui.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, name);
        await theme('dark');
        await expect(retry).toHaveCSS('color', 'rgb(252, 165, 165)');   // the usual red is hard to read on dark
        await theme('light');
        await expect(card('<b>Bold</b>')).not.toContainText('No ratings');
        expect(await offScreen(page, ui)).toEqual([]);
        await retry.click();
        await expect.poll(asked).toHaveLength(2);
        await expect(retry).toBeEnabled();

        await card('<b>Bold</b>').getByRole('button', {name: 'Request'}).click();
        await expect(card('<b>Bold</b>')).toContainText('Quota used up');
        await expect(card('<b>Bold</b>')).not.toContainText('Requested');
        // The fullest row: a badge, both buttons and an error, also on the narrowest phones.
        // Polls, because the iframe can get its new width a little later than the page.
        if (size === 'phone') await page.setViewportSize({width: 320, height: 844});
        await expect.poll(() => offScreen(page, ui)).toEqual([]);
        await page.setViewportSize(viewport);

        await ui.getByRole('button', {name: 'Load more'}).click();
        await expect(ui.locator('.card')).toHaveCount(4);
        await ui.locator('#f-genres-include').fill('Acton');
        await ui.getByRole('button', {name: 'Apply'}).click();
        await expect(ui.getByText('Unknown movie genre: "Acton". Valid: Action')).toBeVisible();
        await ui.locator('#f-genres-include').fill('Action');
        await ui.getByRole('button', {name: 'Apply'}).click();
        await expect(ui.locator('.card .title')).toHaveText(['Filtered']);
    });

    test('TMDB: the active sort button is the order of the list', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'tmdb_discover_ui', {type: 'upcoming'});
        const active = ui.locator('.sort-btn.active');
        await expect(active).toHaveText(['Soonest']);
        for (const [name, sort] of [
            ['Popular', 'popularity.desc'], ['Soonest', 'primary_release_date.asc']
        ] as const) {
            await ui.getByRole('button', {name}).click();
            await expect(active).toHaveText([name]);
            await expect.poll(() => calls).toContain(
                `tmdb_discover_page {"type":"upcoming","page":1,"sort_by":"${sort}"}`
            );
        }
        await expect(ui.locator('.card')).toHaveCount(3);
        expect(await offScreen(page, ui)).toEqual([]);
    });

    test('TMDB: a late answer never replaces the order that was chosen last', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'tmdb_discover_ui', {type: 'popular_tv'});
        const titles = ui.locator('.card .title');
        await expect(titles).toHaveCount(3);
        // Holds every answer back but the one for "Newest".
        await page.evaluate(`{
            const call = window.callTool;
            const held = new Promise((done) => { window.release = done; });
            window.callTool = async (name, args) => {
                const answer = await call(name, args);
                if (args.sort_by !== 'first_air_date.desc') await held;
                return answer;
            };
        }`);
        await ui.getByRole('button', {name: 'Load more'}).click();
        await ui.getByRole('button', {name: 'Top Rated'}).click();
        await ui.getByRole('button', {name: 'Newest'}).click();
        await expect(titles).toHaveText(['Newest show']);
        expect(calls).toHaveLength(3);
        await page.evaluate('release()');
        // Answers arrive in the order they are sent: after this one, the late ones are there too.
        await ui.getByRole('button', {name: 'Ratings'}).click();
        await expect(ui.getByText('No ratings')).toBeVisible();
        await expect(titles).toHaveText(['Newest show']);
        await expect(ui.locator('.sort-btn.active')).toHaveText(['Newest']);
    });

    test('TMDB: the active sort button loads its order again only after a failed load', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'tmdb_discover_ui', {type: 'popular_tv'});
        const titles = ui.locator('.card .title');
        const newest = ui.getByRole('button', {name: 'Newest'});
        const asked = () => calls.filter((c) => c.includes('"sort_by":"first_air_date.desc"'));
        await expect(titles).toHaveCount(3);
        // Only the first answer is a failure.
        await page.evaluate(`{
            const call = window.callTool;
            window.callTool = async (name, args) => {
                window.callTool = call;
                await call(name, args);
                return {isError: true, content: [{type: 'text', text: 'TMDB is away'}]};
            };
        }`);
        await newest.click();
        await expect(ui.getByText('Failed to load: TMDB is away')).toBeVisible();
        await expect(ui.locator('.sort-btn.active')).toHaveText(['Newest']);
        await newest.dblclick();   // the second click finds a load that has not failed
        await expect(titles).toHaveText(['Newest show']);
        expect(asked()).toHaveLength(2);

        await newest.click();
        // Calls arrive in the order they are sent: one from that click would be there before this.
        await ui.getByRole('button', {name: 'Ratings'}).click();
        await expect(ui.getByText('No ratings')).toBeVisible();
        expect(asked()).toHaveLength(2);
        await expect(titles).toHaveText(['Newest show']);
    });

    test('AniList: look closer, request, page and sort', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'anilist_discover_ui', {type: 'trending'});
        const titles = ui.locator('.card .title');
        const card = ui.locator('.card').filter({hasText: 'Anime 7'});
        await expect(titles).toHaveText(['Anime 3', 'Anime 7']);   // the server's order, not by score
        await card.getByRole('button', {name: '···'}).click();
        await expect(card.locator('.overview')).toHaveText('The "whole"story');
        await card.getByRole('button', {name: 'Request'}).click();
        await expect(card).toContainText('Requested');
        expect(calls).toContain('seerr_request_by_title {"title":"Anime 7"}');
        expect(await received()).toContain(
            'POST /seerr/api/v1/request {"mediaType":"tv","mediaId":70,"tvdbId":700,"seasons":"all"}'
        );

        await ui.getByRole('button', {name: 'Load more'}).click();
        await expect(titles).toHaveText(['Anime 3', 'Anime 7', 'Anime 5']);
        await ui.getByRole('button', {name: 'Score ↓'}).click();
        await expect(titles).toHaveText(['Anime 7', 'Anime 3']);
    });

    test('AniList: a late answer never replaces the order that was chosen last', async ({page}) => {
        const {ui} = await openUi(page, client, 'anilist_discover_ui', {type: 'trending'});
        const titles = ui.locator('.card .title');
        await expect(titles).toHaveText(['Anime 3', 'Anime 7']);
        // Holds every answer back but the one for "Title". The one for "Episodes" is a failure.
        await page.evaluate(`{
            const call = window.callTool;
            const held = new Promise((done) => { window.release = done; });
            window.late = 0;
            window.callTool = async (name, args) => {
                const answer = await call(name, args);
                if (name !== 'anilist_ui_page' || args.sort === 'title') return answer;
                window.late += 1;
                await held;
                if (args.sort !== 'ep-desc') return answer;
                return {isError: true, content: [{type: 'text', text: 'AniList is away'}]};
            };
        }`);
        for (const name of ['Load more', 'Score ↑', 'Episodes ↓', 'Title']) {
            await ui.getByRole('button', {name}).click();
        }
        await expect(titles).toHaveText(['Anime 8']);
        await expect.poll(() => page.evaluate('late')).toBe(3);
        await page.evaluate('release()');
        // Answers arrive in the order they are sent: after this one, the late ones are there too.
        await ui.getByRole('button', {name: '···'}).click();
        await expect(ui.locator('.overview')).toHaveText('The "whole"story');
        await expect(titles).toHaveText(['Anime 8']);
        await expect(ui.locator('.sort-btn.active')).toHaveText(['Title']);
    });

    test('AniList: the active sort button loads its order again only after a failed load', async ({page}) => {
        const {ui, calls} = await openUi(page, client, 'anilist_discover_ui', {type: 'trending'});
        const titles = ui.locator('.card .title');
        const title = ui.getByRole('button', {name: 'Title'});
        const more = ui.getByRole('button', {name: 'Load more'});
        const asked = () => calls.filter((c) => c.includes('"sort":"title"'));
        await expect(titles).toHaveCount(2);
        // Only the first answer is a failure.
        await page.evaluate(`{
            const call = window.callTool;
            window.callTool = async (name, args) => {
                window.callTool = call;
                await call(name, args);
                return {isError: true, content: [{type: 'text', text: 'AniList is away'}]};
            };
        }`);
        await title.click();
        await expect(ui.getByText('Failed: AniList is away')).toBeVisible();
        await expect(ui.locator('.sort-btn.active')).toHaveText(['Title']);
        await expect(more).toHaveCount(0);   // there is no list that it could add to
        await title.dblclick();   // the second click finds a load that has not failed
        await expect(titles).toHaveText(['Anime 8']);
        await expect(more).toBeEnabled();
        expect(asked()).toHaveLength(2);

        await title.click();
        // Calls arrive in the order they are sent: one from that click would be there before this.
        await ui.getByRole('button', {name: '···'}).click();
        await expect(ui.locator('.overview')).toHaveText('The "whole"story');
        expect(asked()).toHaveLength(2);
        await expect(titles).toHaveText(['Anime 8']);
    });

    for (const [name, args, first] of pages) {
        test(`${name}: no button needs scrolling sideways`, async ({page}) => {
            const {ui} = await openUi(page, client, name, args);
            await expect(ui.getByRole('button', {name: first}).first()).toBeAttached();
            expect(await offScreen(page, ui)).toEqual([]);
            // The narrowest phones, just above the width where the releases become a table, and a
            // phone on its side. The iframe can get its new width a little later than the page.
            const shown = () => ui.locator('html').evaluate('innerWidth');
            for (const width of size === 'phone' ? [320, 681, 844] : []) {
                await page.setViewportSize({width, height: 844});
                const frame = await page.locator('iframe').boundingBox();
                await expect.poll(shown).toBe(frame?.width);
                expect(await offScreen(page, ui), `at ${width} px`).toEqual([]);
            }
        });
    }
});
