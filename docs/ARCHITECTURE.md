# Architecture

One Node process: an Express server that speaks MCP over HTTP at `/mcp`, signs clients in with OAuth, and passes tool calls
on to the services' own APIs. On disk it keeps only which apps are connected, in one file.

## Project layout

```
src/
  index.ts              Entry point — validates env, starts HTTP server
  server.ts             MCP server (McpServer), tool registry, UI tool registration
  http-transport.ts     Express server, OAuth 2.1 (mcpAuthRouter), /mcp
  oauth-provider.ts     OAuthServerProvider — login page, logins and codes in memory, the apps' tokens
  connection-store.ts   Connected apps and hashes of their tokens in one file, refresh rules
  control.ts            The command to list and disconnect apps, and the socket it uses
  connections.ts        Entry point of that command
  *.spec.ts             Unit tests, next to each module
  testing/              Test helpers: fake fetch, environment, tool runner
  services/
    fetch.ts            fetchFrom: fetch, with an error that names the service
    sonarr.ts           sonarrGet / sonarrPost / sonarrPut / sonarrDelete
    radarr.ts           radarrGet / radarrPost / radarrPut / radarrDelete
    qbittorrent.ts      qbtGet / qbtPost
    seerr.ts            serrGet / serrPost
    anilist.ts          anilistQuery (GraphQL) / currentSeason helper
    tmdb.ts             tmdbGet / resolveGenreIds / resolveGenreNames / resolveWatchProviderIds
  tools/
    types.ts            ToolModule interface
    args.ts             text(): an id as text, refuses a missing one
    arr-list.ts         arrListTool: sonarr_list and radarr_list
    sonarr.ts           17 Sonarr tools
    radarr.ts           15 Radarr tools
    qbittorrent.ts      4 qBittorrent tools
    seerr.ts            10 Seerr tools + applyBlocklistFilter helper
    anilist.ts          4 AniList tools + fetchAnilistUI helper
    tmdb.ts             3 TMDB tools (discover_page, discover_movie, discover_tv) + fetchTmdbDiscoverPage/applyCommonFilters helpers
ui/
  call-tool.ts          Runs a tool from a page; a failed call is thrown as an error
  call-tool.spec.ts     Its unit tests, which run with the ones in src/
  connect.ts            Connects a page to the chat app, and keeps it in the chat app's theme
  connect.spec.ts       Its unit tests
  sonarr-releases/      Release browser iframe for Sonarr interactive search
    index.html          Vite entry
    main.ts             App class, release table, Grab logic
  radarr-releases/      Release browser iframe for Radarr interactive search
    index.html
    main.ts
  tmdb-discover/        Discovery card grid for TMDB (trending/popular/upcoming/airing/top rated)
    index.html
    main.ts             Poster cards, Request button, Load more pagination
    sort.ts             The sort buttons of each list
  anilist/              Anime browser card grid (trending/popular/seasonal/search)
    index.html
    main.ts             Cover art cards, score badges, Request via Seerr button
e2e/
  fakes.ts              Stand-ins for all services, with made-up data
  app-settings          The app's settings in these tests: every service is a stand-in
  helpers.ts            MCP client, and the chat app's side of a UI page
  server.spec.ts        Sign-in in a browser, refused clients, one call per service
  ui.spec.ts            Each page in a browser, at phone and desktop width
  replaced.spec.ts      A signed-in and a disconnected app after the container was replaced, on the same volume
test-plan/              Test cases for every tool, input and control of the pages, how to run them, and reports
  run.sh                Starts the app with stand-ins and runs the test cases of one area
  harness.ts            The scriptable stand-in, and what reads a plan and writes the results
  tools/                plan.md, and cases.ts for the test cases that no automated test covers
  pages/                The same for the pages, in a browser at phone and desktop width
  real-services/        plan.md only: what the owner checks by hand before a release
scripts/
  build-ui.ts           Bundles all 4 UI apps to single-file HTML (Vite)
  ci.sh                 The `checks` job: types, lint, unit tests, build, leak check
  e2e.sh                The `e2e` job: the real image, stand-ins and browser in containers without a network
  e2e-no-docker.sh      The same tests against dist/ as plain processes (`e2e.sh --no-docker`)
  release.sh            Release steps, run by release.yml
  leak-check.sh         Refuses private addresses in the repo
```

## Tool counts

| Service | Regular tools | UI app tools |
|---|---|---|
| Sonarr | 17 | 1 (interactive search) |
| Radarr | 15 | 1 (interactive search) |
| qBittorrent | 4 | — |
| Seerr | 10 | — |
| AniList | 4 | 1 (trending / popular / seasonal / search) |
| TMDB | 3 | 1 (trending / trending today / trending movies / trending movies today / trending TV / trending TV today / popular movies / popular TV / upcoming / airing TV / top rated movies / top rated TV) |
| **Total** | **53** | **4** → **57 served** |

Regular tools are registered via `server.registerTool()` and appear in `ALL_TOOLS`. UI app tools are registered via `registerAppTool()` from `@modelcontextprotocol/ext-apps/server` and render HTML iframes in Claude.ai chat. `TOOL_COUNT` in `server.ts` must equal `ALL_TOOLS.length + (number of registerAppTool calls)`.

## Adding a new tool

1. Add an entry to the relevant `src/tools/*.ts` array following the `ToolModule` interface in `src/tools/types.ts`.
2. No registration needed — `ALL_TOOLS` in `src/server.ts` is iterated automatically via `server.registerTool()`.
3. For a UI app tool, use `registerAppTool()` in `server.ts` with a `z.strictObject()`, and update `TOOL_COUNT`.
4. Add a row in `src/tools/all-tools.spec.ts`; the suite fails without one. It tests valid, wrong, missing and
   unknown arguments and a service that fails. A tool that does more than pass one request on also gets its own test.
5. Add the tool and its inputs to `test-plan/tools/plan.md`, and the controls of a page to `test-plan/pages/plan.md`; a
   run of these plans fails without them.
6. Update the counts above and in README.md.

## Sign-in and requests

Claude.ai authenticates via OAuth 2.1 authorization code + PKCE:
1. Claude.ai registers at `POST /register`
2. Browser redirects to `GET /authorize` — login form appears
3. User enters `MCP_AUTH_TOKEN` and submits to `POST /oauth/submit`; the page only holds a random login id, what it stands
   for (client, redirect address, PKCE challenge) stays on the server for 10 minutes
4. Server redirects back with a one-time code (5 minutes) → Claude.ai exchanges it for its own tokens
5. The access token is used as Bearer on all `/mcp` calls and ends after 24 hours. The refresh token gets a new pair at
   `POST /token` and ends after 90 days

`MCP_AUTH_TOKEN` is only for step 3: `/mcp` refuses it, and no answer contains it.

Anyone can register a client: registration only names an app, it proves nothing. So an app's
tokens go only to that app, after its own sign-in or refresh. Every app is a public client without a secret, whatever it asks
for. A registration is kept in memory until its sign-in is finished, and in the file after that.

`/mcp` answers a missing, unknown or expired token with 401 and a `WWW-Authenticate` header that points to the sign-in
details, so the app knows that it must refresh or sign in.

### Connected apps

`connection-store.ts` keeps them in `connections.json` in `DATA_DIR`: the registration, dates, and HMAC hashes of the tokens
with `MCP_AUTH_TOKEN` as the key, so replacing that signs every app out. [The design](app-tokens-design.md) explains the
rules. In short:

- Each refresh gives a new pair. The old refresh token works until 60 seconds after the first use of the new pair; after that
  it counts as stolen, and the app is disconnected.
- Tokens are sent only after they are saved. When that fails, the answer is 500, never 401 or `invalid_grant`: an app could
  throw away valid tokens because of those.
- The server that started last owns the file. Another one on the same file answers everything with 503, also `/health`, and
  so does a server whose file is missing or unreadable. The server opens the file only after it has its port, so a second
  start on the same address and port changes nothing.
- Ending a connection blocks the app at once, even when that can't be saved. The server then tries again every 10 seconds.

An app ends its own connection at `POST /revoke`, with either token. The owner uses `connections.js`, which asks the running
server through a socket in `<temporary folder>/arr-mcp-<port>/`. Only the server's user can open that folder, so the socket
isn't reachable from the network, and only the server writes the file. If the socket can't be made, the server logs that and
runs without the command. The folder has the port in its name but not `MCP_HOST`: of two servers with the same port on
different addresses, the one that started last takes the socket, and the command no longer reaches the other. Give each
server its own port.

There are no sessions. Every request to `/mcp` gets its own MCP server object and transport, which are thrown away after the
answer. So an answer can only go to the request that asked for it, however many apps work at the same moment, and a restart
leaves nothing behind that an app could miss. The server never sends anything on its own, so `GET` and `DELETE` on `/mcp`
answer 405. A session ID that an app kept from an earlier version is ignored.

## Key implementation notes

**Seerr blocklist filtering** — Seerr's discover API does not apply `blocklistLanguage` / `blocklistRegion` server-side; the web UI filters client-side. `seerr_discover` calls `applyBlocklistFilter()` which fetches `/settings/main` and `/blocklist` in parallel and filters results by language, country, and individual tmdbId before returning. The TMDB discovery tools (`tmdb_*`) are a separate, TMDB-native discover path and are not currently run through this filter.

**Release search filtering** — Sonarr and Radarr return blocklisted releases with `rejected: true`. All four release search paths filter these out before returning.

**UI dark mode** — `ui/connect.ts` applies `prefers-color-scheme` immediately on iframe load as a fallback. The chat app's theme overrides it: `app.getHostContext()` has the one at the start, once the page is connected, and `app.onhostcontextchanged` only fires on *changes*.

**AniList cover images** — CSP for `https://s4.anilist.co` is declared on the content item in `registerAppResource` (not the resource listing config). Same pattern applies for TMDB images (`https://image.tmdb.org`) in the TMDB discovery UI.

**TMDB discover filters** — `applyCommonFilters()`/`applyYearFilters()` in `tools/tmdb.ts` are shared across `tmdb_discover_movie`, `tmdb_discover_tv`, and the UI's `tmdb_discover_page` pagination helper — add a new filter there once, not per call site. Filters only take effect on `/discover`-backed types (`popular_movies`, `popular_tv`, `upcoming`, `airing_tv`); `trending*` and `top_rated_*` hit TMDB endpoints that don't accept discover-style query params, so those types have no `mediaType` in `TMDB_DISCOVER_CONFIGS`: `fetchTmdbDiscoverPage()` refuses filters for them, and the UI filter bar is hidden. A content rating (`certification`) is refused for the TV types, because TMDB has it for movies only.

**Sonarr/Radarr tags** — `sonarr_add_series` and `radarr_add_movie` require tags, by label. An unknown label is refused with
the list of existing ones; nothing is added.

**qBittorrent behind a VPN container** — `QBT_URL` points at gluetun by default, because qBittorrent then shares its
network. `qbt_sync_vpn_port` reads `/tmp/gluetun/forwarded_port`: mount that folder from gluetun, or don't use the tool.

**qBittorrent 4 and 5** — Version 5 calls "paused" "stopped", and each version knows only its own word. This comes from the
source of 4.6.7, 5.0.0 and 5.1.0, and wasn't tried with a running one. When adding, both ignore the field of the other, so
`qbt_add_torrent` sends `paused` and `stopped`. A filter that a version doesn't know gives all torrents and no error, so for
`paused` and `stopped`, `qbt_list_torrents` first asks for the version (`/api/v2/app/version`).
The filter for torrents with an error is `errored` in both; `error` is only a state in the list. This wasn't tried with a
running one, either.

**Test addresses** — `TMDB_URL` and `ANILIST_URL` exist only so the end-to-end suite can use its stand-ins.
