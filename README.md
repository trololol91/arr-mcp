# arr-mcp

A remote MCP server for managing your arr stack via Claude.ai on mobile. Ask Claude to fix bad downloads, block release groups, request new content, browse trending anime, and check what's popular — all from your phone.

## Tools (57)

| Service | Count | Highlights |
|---|---|---|
| **Sonarr** | 17 + 1 UI | find/add/remove/update series, episode history, delete file, blocklist, interactive search, **release browser UI**, grab release, queue management, tags, release profiles |
| **Radarr** | 15 + 1 UI | find/add/remove/update movie, history, delete file, blocklist, interactive search, **release browser UI**, grab release, queue management, tags, release profiles |
| **qBittorrent** | 4 | list torrents, delete torrent, add via magnet, sync VPN port |
| **Seerr** | 10 | search, trending/popular/upcoming, request movie/TV, approve/decline, recommendations, ratings |
| **AniList** | 4 + 1 UI | trending anime, popular, current season, search with recommendations, **anime browser UI** with cover art and one-click Seerr request |
| **TMDB** | 3 + 1 UI | rich discover filtering (year, genre AND/OR, rating range, language, runtime, watch provider, sort, and certification for movies) for movies/TV, **discovery card UI** (trending/popular/upcoming/airing/top rated) |

### Interactive UI tools

These render directly in Claude.ai chat as card grids or tables:

| Tool | What it shows |
|---|---|
| `sonarr_interactive_search_ui` | Release table with Grab button — no GUID copy-paste needed |
| `radarr_interactive_search_ui` | Same for movies |
| `tmdb_discover_ui` | Movies and TV shows from TMDB with one-click Request |
| `anilist_discover_ui` | Anime with cover art and one-click Seerr request |

The `type` option picks the list:

| Tool | `type` |
|---|---|
| `tmdb_discover_ui` | `trending`, `trending_movies`, `trending_tv` (this week); the same with `_day` for today; `top_rated_movies`, `top_rated_tv` |
| `tmdb_discover_ui`, with full filter bar (genre, rating range, year, language, watch provider) | `popular_movies`, `popular_tv`, `upcoming` (movies), `airing_tv` |
| `anilist_discover_ui` | `trending`, `popular` (all time), `seasonal` (`season` and `year`, default the current season), `search` (needs `query`) |

A filter that the chosen list can't use is refused.

## Example workflows

**Fix a bad download**
> "Rick and Morty S09E05 is playing the wrong episode"
> → finds series → gets episode → checks history → deletes file → blocklists release → searches for replacement

**Pick a specific release**
> "Show me available releases for Severance S02E01"
> → interactive search UI renders a clickable release table → click Grab → downloading

**Browse trending / request content**
> "Show me what's trending"
> → TMDB discovery UI loads with poster cards → click Request on anything you want

**Filtered discovery**
> "Show me highly-rated Korean thrillers from the last 5 years, available on Netflix"
> → `tmdb_discover_tv` filters by genre, language, rating, year range, and watch provider → present top matches

**Discover anime**
> "What anime is airing this season?"
> → AniList seasonal UI shows cover art, score, genres → click Request → adds via Seerr

**Anime recommendation workflow**
> "Find something similar to Attack on Titan"
> → `anilist_search` returns results + recommendations → "request the top recommendation"
> → searches Seerr by title, requests first TV match

**Manage requests**
> "What requests are pending in Seerr?"
> → lists pending → "approve the first one" → approved

**Fix stalled downloads after VPN reconnect**
> "Downloads are stalled"
> → sync VPN port → qBittorrent updated

## Setup

### Requirements

- Docker with the arr stack running (Sonarr, Radarr, qBittorrent, Seerr/Overseerr)
- A public HTTPS URL pointing to the server (e.g. via Cloudflare Tunnel)
- An app that supports remote MCP servers, such as Claude (check that your plan allows custom connectors)

### Quick start with docker-compose

Copy `docker-compose.example.yml`, fill in your values, and run:

```bash
cp docker-compose.example.yml docker-compose.yml

# Generate a strong auth token
openssl rand -hex 32

# Edit docker-compose.yml — set ISSUER_URL, MCP_AUTH_TOKEN, and all API keys

docker compose up -d
```

The image is on GHCR once the first version is released; until then, build it from source.

### Build from source

```bash
git clone https://github.com/trololol91/arr-mcp
cd arr-mcp
docker build -t arr-mcp .
```

To run it without the compose file, add `-v arr-mcp-data:/data`, so that apps stay signed in when the container is replaced.

### Connect to Claude.ai

1. claude.ai → Settings → Integrations → Add custom connector
2. URL: `https://your-domain.com/mcp`
3. Complete the OAuth login with your `MCP_AUTH_TOKEN`. The app gets a token of its own and refreshes it by itself; after 90
   days without use it has to sign in again

Once connected, Claude will list all 57 tools automatically. No configuration beyond env vars is needed.

### Connected apps

Each app that signed in stays connected until you disconnect it, or until it wasn't used for 90 days.

```bash
docker compose exec arr-mcp node dist/connections.js list
docker compose exec arr-mcp node dist/connections.js disconnect <id>
docker compose exec arr-mcp node dist/connections.js disconnect --all
```

- A disconnected app is refused from its next request on. It can only come back with `MCP_AUTH_TOKEN`.
- Apps choose their own names. Look at the return address and the dates too before you disconnect one.
- An app that was removed and added again can be in the list twice. The older one can go.
- After you replace `MCP_AUTH_TOKEN`, every app is locked out, but the old ones stay in the list until they expire. Clear it
  with `disconnect --all`, before you sign in again.
- With `read_only: true`, the command needs a writable `/tmp` (`tmpfs: /tmp`).

## Configuration

See `docker-compose.example.yml` for an annotated example.

| Variable | Default | Description |
|---|---|---|
| `MCP_AUTH_TOKEN` | required | Secret token, entered once when an app signs in. `openssl rand -hex 32` |
| `ISSUER_URL` | `http://localhost:3000` | Public HTTPS address of this server |
| `SONARR_URL` | `http://sonarr:8989` | |
| `SONARR_API_KEY` | required | Sonarr → Settings → General |
| `RADARR_URL` | `http://radarr:7878` | |
| `RADARR_API_KEY` | required | Radarr → Settings → General |
| `SEERR_URL` | `http://seerr:5055` | |
| `SEERR_API_KEY` | needed for Seerr tools | Seerr → Settings → General |
| `QBT_URL` | `http://gluetun:9081` | qBittorrent WebUI. The server doesn't sign in: allow its address in qBittorrent |
| `TMDB_API_KEY` | required | themoviedb.org → Settings → API |
| `MCP_PORT` | `3000` | |
| `DATA_DIR` | `./data`, in the image `/data` | Folder for the connected apps. Keep it on a volume, one per server |

The server expects one reverse proxy (or tunnel) in front of it.

## Development

Node 24. How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm install          # also activates the pre-commit hook
npm run build:ui     # the UI pages, needed once before `npm run dev`
npm run dev          # reads .env
npm run lint:fix
npm test
scripts/ci.sh        # everything the `checks` job runs
scripts/e2e.sh       # the `e2e` job: real image, stand-ins for all services, a browser (needs Docker)
scripts/e2e.sh --no-docker   # the same tests without the image, for a machine without Docker
```

Without Docker, the test server listens on port 3000 of all network interfaces for the seconds that the tests take. It has
a random token and made-up data.

[test-plan/](test-plan/README.md) lists every tool and input with its test cases, and has the reports of the runs by hand.

Changes arrive as pull requests. Both jobs must pass and the owner must approve.

## Releases

1. Go through the checklist below with an image built from `main`, and note the tested commit in the release pull request.
   If anything but the version and `CHANGELOG.md` changes after it, repeat the checks that it affects.
2. A pull request sets the version in `package.json` and `package-lock.json` (`npm version X.Y.Z --no-git-tag-version`)
   and renames "Unreleased" in `CHANGELOG.md` to that version. `scripts/release.sh check vX.Y.Z` checks both.
3. After it is merged, the tag `vX.Y.Z` is pushed on that commit of `main`. The release workflow tests the commit again.
4. The `publish` job waits until the owner approves it on GitHub. Only then are the image
   (`ghcr.io/trololol91/arr-mcp`, tags `X.Y.Z`, `X.Y` and `latest`) and the GitHub release published.

Step 4 depends on repository settings: an environment named `release` with the owner as required reviewer, limited to
tags `v*`, without a bypass for administrators.

### Checklist before a release

The automatic tests use stand-ins and made-up data. These checks need the real thing:

- [ ] **Updating**, before anything else: with an app that signed in before the update and wasn't used for more than a day,
      so that it has to refresh its token. It still works, unless the "Upgrade notes" in `CHANGELOG.md` say otherwise.
- [ ] **Sign in** with a real chat app: remove the connector, add it again and enter the access token. The login page shows
      where the login goes.
- [ ] **One tool per service** in that chat app. These only read: `sonarr_list`, `radarr_list`,
      `qbt_list_torrents`, `seerr_get_requests`, `tmdb_discover_movie`, `anilist_discover`.
- [ ] **The pages**, in light and in dark, on a phone and on a computer: `sonarr_interactive_search_ui`,
      `radarr_interactive_search_ui`, `tmdb_discover_ui`, `anilist_discover_ui`. Everything can be read, and pictures load.
      Pick an episode and a movie that have releases. "Grab" and "Request" act on the real services: don't click them
      unless you mean to.

A bug found here gets an issue, and a test if one can catch it.

## Security

See [SECURITY.md](SECURITY.md) for reporting a vulnerability and for what to know when you run this server.

## Licence

[MIT](LICENSE)
