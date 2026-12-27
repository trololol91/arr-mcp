import {App, PostMessageTransport} from '@modelcontextprotocol/ext-apps';

import {callTool, readResult} from '../call-tool.js';

interface AnilistItem {
    id: number;
    ro: string;
    en: string | null;
    ep: number | null;
    sc: number | null;
    st: string | null;
    ss: string | null;
    ge: string[];
    su: string | null;
    dsc: string | null;
    img: string | null;
}

interface PageData {
    type: string;
    page: number;
    hasNextPage: boolean;
    items: AnilistItem[];
}

let currentType = '';
let currentPage = 1;
let hasNextPage = false;
let currentQuery: string | undefined;
let currentSeason: string | undefined;
let currentYear: number | undefined;
let grid: HTMLElement | null = null;
let allItems: AnilistItem[] = [];
let currentSort: SortKey = 'score-desc';
/** Counts the reloads: an answer to an older request no longer fits the sort buttons. */
let reloads = 0;
/** The last reload failed: the active sort button then loads its order again. */
let reloadFailed = false;

// 'default' is the list's own order, as the server sends it.
type SortKey = 'default' | 'score-desc' | 'score-asc' | 'title' | 'ep-desc';

const sortItems = (items: AnilistItem[]): AnilistItem[] => {
    return [...items].sort((a, b) => {
        switch (currentSort) {
            case 'default': return 0;
            case 'score-asc': return (a.sc ?? -1) - (b.sc ?? -1);
            case 'title': return (a.en ?? a.ro).localeCompare(b.en ?? b.ro);
            case 'ep-desc': return (b.ep ?? -1) - (a.ep ?? -1);
            default: return (b.sc ?? -1) - (a.sc ?? -1); // score-desc
        }
    });
};

const escHtml = (s: string): string => {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

const scoreBadge = (sc: number | null): string => {
    if (!sc) return '';
    const cls = sc >= 75 ? 'score' : sc >= 60 ? 'score score-mid' : 'score score-low';
    return `<span class="${cls}">${sc}</span>`;
};

const statusBadge = (st: string | null): string => {
    if (st === 'RELEASING') return '<span class="badge-releasing">Airing</span>';
    return '';
};

const renderCards = (items: AnilistItem[], container: HTMLElement): void => {
    for (const item of items) {
        const card = document.createElement('div');
        card.className = 'card';

        const cover = item.img
            ? `<img class="cover" src="${escHtml(item.img)}" alt="" loading="lazy">`
            : '<div class="cover-placeholder">🎌</div>';

        const displayTitle = item.en ?? item.ro;
        const subtitle = item.en ? `<div class="romaji">${escHtml(item.ro)}</div>` : '';

        const metaParts: string[] = [];
        if (item.ss) metaParts.push(item.ss);
        if (item.ep) metaParts.push(`${item.ep} eps`);
        if (item.su) metaParts.push(item.su);
        const meta = metaParts.length ? `<div class="meta">${escHtml(metaParts.join(' · '))}</div>` : '';

        const genres = item.ge.length
            ? `<div class="genres">${item.ge.map((g) => `<span class="genre">${escHtml(g)}</span>`).join('')}</div>`
            : '';

        const descText = item.dsc ?? '';
        const descTruncated = descText.length > 150;
        const desc = descText
            ? `<div class="overview">${escHtml(descTruncated ? descText.slice(0, 150) : descText)}${descTruncated ? ' <button class="overview-more">···</button>' : ''}</div>`
            : '';

        card.innerHTML = `
            ${cover}
            <div class="info">
                <div class="title" title="${escHtml(displayTitle)}">${escHtml(displayTitle)}</div>
                ${subtitle}
                ${meta}
                ${genres}
                ${desc}
                <div class="actions">
                    ${scoreBadge(item.sc)}
                    ${statusBadge(item.st)}
                    <button class="req">Request</button>
                </div>
            </div>`;

        const moreBtn = card.querySelector<HTMLButtonElement>('button.overview-more');
        if (moreBtn) moreBtn.addEventListener('click', () => void handleExpandDescription(item, moreBtn));

        const btn = card.querySelector<HTMLButtonElement>('button.req');
        if (btn) {
            btn.addEventListener('click', () => void handleRequest(item, btn));
        }

        container.appendChild(card);
    }
};

const handleExpandDescription = async (
    item: AnilistItem,
    btn: HTMLButtonElement
): Promise<void> => {
    btn.textContent = '…';
    btn.disabled = true;
    try {
        await connectionReady;
        const description = await callTool(app, 'anilist_get_description', {id: item.id}) as string;
        const ovEl = btn.closest('.overview')!;
        ovEl.textContent = description;
    } catch {
        btn.textContent = '···';
        btn.disabled = false;
    }
};

const handleRequest = async (item: AnilistItem, btn: HTMLButtonElement): Promise<void> => {
    btn.disabled = true;
    btn.textContent = '…';
    try {
        await connectionReady;
        await callTool(app, 'seerr_request_by_title', {
            title: item.ro,
            ...(item.en ? {altTitle: item.en} : {})
        });
        const actions = btn.parentElement!;
        actions.innerHTML = '<span class="req-ok">✓ Requested</span>';
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        btn.disabled = false;
        btn.textContent = 'Request';
        const errSpan = document.createElement('span');
        errSpan.className = 'req-err';
        errSpan.textContent = msg;
        btn.parentElement!.appendChild(errSpan);
    }
};

const renderAll = (): void => {
    if (!grid) return;
    grid.innerHTML = '';
    renderCards(sortItems(allItems), grid);
};

const fetchPage = async (page: number): Promise<PageData> =>
    await callTool(app, 'anilist_ui_page', {
        type: currentType,
        page,
        sort: currentSort,
        ...(currentQuery ? {query: currentQuery} : {}),
        ...(currentSeason ? {season: currentSeason} : {}),
        ...(currentYear ? {year: currentYear} : {})
    }) as PageData;

const refetchWithSort = async (): Promise<void> => {
    const reload = ++reloads;
    reloadFailed = false;
    allItems = [];
    currentPage = 1;
    if (grid) grid.innerHTML = '<div style="padding:8px 0;color:var(--text2)">Loading…</div>';
    const footer = document.getElementById('footer');
    if (footer) footer.innerHTML = '';
    try {
        await connectionReady;
        const data = await fetchPage(1);
        if (reload !== reloads) return;
        currentPage = data.page;
        hasNextPage = data.hasNextPage;
        allItems = data.items;
        renderAll();
        updateFooter();
    } catch (err: unknown) {
        if (reload !== reloads) return;
        reloadFailed = true;
        const msg = err instanceof Error ? err.message : String(err);
        if (grid) grid.innerHTML = `<div style="color:var(--error)">Failed: ${escHtml(msg)}</div>`;
    }
};

const SORT_BUTTONS: [SortKey, string][] = [
    ['score-desc', 'Score ↓'], ['score-asc', 'Score ↑'], ['title', 'Title'], ['ep-desc', 'Episodes ↓']
];
const OWN_ORDER: Record<string, string> = {trending: 'Trending', popular: 'Popular'};

const initGrid = (): void => {
    const ownOrder = OWN_ORDER[currentType];
    currentSort = ownOrder ? 'default' : 'score-desc';
    const sorts = [...(ownOrder ? [['default', ownOrder]] : []), ...SORT_BUTTONS];
    const buttons = sorts.map(([key, label]) =>
        `<button class="sort-btn${key === currentSort ? ' active' : ''}" data-sort="${key}">${label}</button>`
    ).join('');
    document.body.innerHTML = `
        <div id="sort-bar">
            <span class="sort-label">Sort:</span>
            ${buttons}
        </div>
        <div class="grid"></div>
        <div id="footer"></div>`;
    grid = document.querySelector('.grid')!;
    document.querySelectorAll<HTMLButtonElement>('button.sort-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.dataset.sort === currentSort && !reloadFailed) return;
            currentSort = btn.dataset.sort as SortKey;
            document.querySelectorAll('button.sort-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            void refetchWithSort();
        });
    });
};

const updateFooter = (): void => {
    const footer = document.getElementById('footer')!;
    if (currentType !== 'search' && hasNextPage) {
        footer.innerHTML = `<button id="load-more">Load more (page ${currentPage})</button>`;
        document.getElementById('load-more')!.addEventListener('click', () => void loadMore());
    } else {
        footer.innerHTML = '';
    }
};

const loadMore = async (): Promise<void> => {
    const reload = reloads;
    const btn = document.getElementById('load-more') as HTMLButtonElement;
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
    try {
        await connectionReady;
        const data = await fetchPage(currentPage + 1);
        if (reload !== reloads) return;
        currentPage = data.page;
        hasNextPage = data.hasNextPage;
        allItems.push(...data.items);
        renderAll();
        updateFooter();
    } catch {
        if (btn) { btn.disabled = false; btn.textContent = 'Load more'; }
    }
};

const app = new App({name: 'anilist-browser', version: '1.0.0'}, {});

app.ontoolinput = (params) => {
    const args = params.arguments;
    currentQuery = args?.query as string | undefined;
    currentSeason = args?.season as string | undefined;
    currentYear = args?.year as number | undefined;
    document.body.innerHTML = '<div id="loading">Loading…</div>';
};

app.ontoolresult = (params) => {
    try {
        const data = readResult(params) as PageData;
        currentType = data.type;
        currentPage = data.page;
        hasNextPage = data.hasNextPage;
        allItems = data.items;
        reloadFailed = false;
        initGrid();
        renderAll();
        updateFooter();
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        document.body.innerHTML = `<div id="error">Failed to load: ${escHtml(msg)}</div>`;
    }
};

if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
    document.documentElement.dataset.theme = 'dark';
}

app.onhostcontextchanged = (ctx) => {
    const theme = (ctx as {theme?: string}).theme;
    if (theme) document.documentElement.dataset.theme = theme;
};

const connectionReady = app.connect(new PostMessageTransport(window.parent, window.parent));
