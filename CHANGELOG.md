# Changelog

One section per release, newest first. Pull requests add their line under "Unreleased"; the release pull request
renames that heading to the version and starts a new one. Put what someone must do when updating first, under
"Upgrade notes".

## Unreleased

### Changes

- The pages open in the chat app's theme. Before, they opened in the one of the device, and followed the chat app only
  when it changed its theme later. When the chat app gives no theme, they still have the device's (#86).
- The new optional setting `MCP_HOST` gives the IP address that the server listens on, such as `127.0.0.1` when only this
  computer may connect. Without it, the server listens on all network interfaces, as before (#83).

## 0.4.0

### Upgrade notes

`qbt_delete_torrent` takes the hash of one torrent, which has 40 hexadecimal characters, and refuses everything else (#79).
Change saved prompts that delete several torrents with `|` between the hashes, or every torrent with `all`: they need one
call for each torrent.

### Changes

- On a phone, the pages with Sonarr and Radarr releases fit the screen: each release shows its details below the title,
  with "Grab" next to them. Before, the "Grab" buttons were off the screen. In a wider window that is still too narrow for
  the whole table, long group and indexer names wrap instead of pushing "Grab" out (#46).
- On the TMDB page, the active sort button is the order that the list has. Upcoming movies start with the new button
  "Soonest"; before, "Popular" was marked there and did nothing. For shows, "Newest" asks TMDB for the newest first air
  date; before, it sent an order that exists for movies only. When you choose another order or filter while the
  page still loads, a late answer no longer replaces the list that you chose last (#40).
- On the TMDB page, when an order can't be loaded, a click on its button tries again. Before, that click did nothing
  (#75).
- On the AniList page, when an order can't be loaded, a click on its button tries again. Before, that click did nothing.
  When you choose another order while the page still loads, a late answer no longer replaces the list that you chose
  last (#85).
- On the pages with Sonarr and Radarr releases, "Grab" stays when a release can't be grabbed, with the reason below, so
  you can try again. Before, the reason took its place, and you had to search again (#87).
- `qbt_delete_torrent` deletes one torrent per call and refuses everything but one torrent hash. Before, the hash `all`
  deleted every torrent, with `deleteFiles` also their files, and several hashes with `|` between them worked, too
  (#79).
- When a service answers with something that isn't JSON, such as the login page of a proxy in front of it, the error names
  the service. Before, it was only "Unexpected token", and the qBittorrent tools gave no error: `qbt_list_torrents` gave
  the page as the list of torrents. An answer with nothing in it is now an error too, when a tool only reads (#80).
- With qBittorrent 5, `qbt_add_torrent` with `paused` adds a torrent without starting it, and `qbt_list_torrents` with the
  filter `paused` gives only the torrents that wait. Version 5 calls this "stopped" and ignores the old word, so before, the
  torrent started and the list had every torrent. The filter also takes `stopped`; both words work with version 4 and 5.
  Tried with qBittorrent 4.6.7 and 5.3.1 (#81).
- The filter of `qbt_list_torrents` for torrents with an error is now called `errored`, as in qBittorrent, and `error` works,
  too. Before, `error` went to qBittorrent, which doesn't know that word and gives every torrent. This wasn't tried with a
  running one, either (#81).

## 0.3.0

### Upgrade notes

If you deleted a season with `sonarr_remove_series` in 0.1.0 to 0.2.0, check the show's other seasons: those releases
delete the files of all seasons. Don't delete a season with that tool before you have updated (#61).

The tools that open a TMDB or AniList page have new names, and so do the ones for lists from Sonarr, Radarr and AniList
and for lists, recommendations and requests from Seerr (#7). If your app doesn't show them, refresh the connector or add
it again. Permissions that you gave to the old tools have to be given again, and saved prompts that name an old tool
have to be changed.

In TMDB pages that are already open in a chat, "Request" shows an error after the update. Open the page again.

`sonarr_remove_series` refuses the `monitor` values `future`, `missing` and `existing`, and with a `seasonNumber`
everything but `all` and `none` (#53, #67). Change saved prompts that use them.

`sonarr_remove_series` removes a whole series only with `removeSeries: true`, and then keeps its files unless the call
has `deleteFiles: true` (#59). Change saved prompts that remove a series.

### Changes

- `sonarr_remove_series` with a `seasonNumber` deletes the files of that season only. In 0.1.0 to 0.2.0 it deletes the
  files of all seasons, because Sonarr ignores the season in that request (#61).
- 57 tools instead of 92 (#7). The next points say which ones were merged.
- One tool for all TMDB pages and one for all AniList pages, with the list as `type`. The old names are gone:
  `tmdb_popular_movies_ui` is now `tmdb_discover_ui` with the type `popular_movies`, `anilist_search_ui` is
  `anilist_discover_ui` with the type `search`, and so on (#7).
- These two tools, `tmdb_discover_page` and `anilist_ui_page` refuse a filter that the chosen list can't use, such as a
  genre for `trending` or a content rating for TV. Before, some of them ignored it (#7).
- `seerr_discover` replaces `seerr_trending`, `seerr_popular_movies`, `seerr_popular_tv` and `seerr_upcoming_movies`, with
  the list as `type`: `trending`, `popular_movies`, `popular_tv` or `upcoming`. `seerr_discover_page`, which no page used,
  is gone (#7).
- `seerr_recommendations` replaces `seerr_movie_recommendations` and `seerr_tv_recommendations`, with `mediaType` (`movie`
  or `tv`) for what the id belongs to (#7).
- `anilist_discover` replaces `anilist_trending`, `anilist_popular` and `anilist_seasonal`, with the list as `type`:
  `trending`, `popular` or `seasonal`. `season` and `year` work only with `seasonal` (#7).
- `seerr_request` replaces `seerr_request_movie`, `seerr_request_tv` and `seerr_request_by_tmdb`, with `mediaType` (`movie`
  or `tv`). `seasons` works for shows only. The TVDB id of a show is looked up, so there is no `tvdbId` any more, and a show
  without one in Seerr is refused (#7).
- `sonarr_list` replaces seven tools that only read: `sonarr_get_queue`, `sonarr_get_calendar`, `sonarr_get_missing`,
  `sonarr_get_health`, `sonarr_get_disk_space`, `sonarr_get_tags` and `sonarr_get_release_profiles`. The end of the old name
  is the `type`. `days` works only with `calendar` and `pageSize` only with `missing`. `radarr_list` does the same for
  Radarr (#7).
- `tmdb_discover_tv` has no `certification` and `certification_country` any more: TMDB has them for movies only, so the
  answer only looked filtered (#7).
- A tool refuses an argument that it doesn't have, and names it. Before, a misspelled argument was ignored and the tool
  ran with its defaults, which for some tools means deleting files (#35).
- The login page also says where the login goes when that is not a website: it shows the whole address that opens the app.
  Apps can't register `file:` and `blob:` return addresses any more (#19).
- `seerr_get_ratings` answers "no ratings" only when Seerr says so with the status 404. Before, any error with `404` in
  its text, such as one for the id 14043, was hidden that way too (#38).
- `seerr_request`, `seerr_get_overview` and `seerr_get_ratings` refuse a `mediaType` other than `movie` and `tv`.
  Before, anything but `movie` counted as TV, so `Movie` requested the show with the movie's id (#36).
- `sonarr_remove_series` says that nothing was deleted when `deleteFiles` is `false` for a season; it used to answer
  "Deleted". It also refuses an unknown `monitor` value, such as `nonee`, which looked like a success before (#37).
- When a service can't be reached, the answer names it and says why, such as "Sonarr can't be reached (ECONNREFUSED)".
  When the connection breaks before the answer, it says that the request may have been carried out. Before, both were
  only "fetch failed" (#39).
- On the TMDB page, "Ratings" says when the ratings could not be loaded, and can be pressed again. Before, that looked
  like a title without ratings (#48).
- `sonarr_remove_series` refuses the `monitor` values `missing` and `existing`, which changed nothing but looked like a
  success. With a `seasonNumber` it accepts only `all` and `none`; before, every value but `none` turned the season on.
  `sonarr_add_series` refuses an unknown `monitor` value and names the valid ones, and sends `first` and `latest`
  under the names that Sonarr has for them (#53).
- `sonarr_remove_series` refuses the `monitor` value `future`, which turned every season off, also for episodes that had
  not aired yet. With a `monitor` value and a `seasonNumber` that the series doesn't have, it fails and names the seasons
  there are; before, nothing changed but it looked like a success (#67).
- `sonarr_remove_series` with only a `seriesId` is refused, and the message names the options. Before, it removed the
  whole series and deleted its files. That now takes `removeSeries: true`, and `deleteFiles: true` for the files; for one
  season, `deleteFiles` is still `true` by default (#59).

## 0.2.0

### Upgrade notes

Every app has to sign in once more. In this order:

1. Add a volume for `/data`, as in `docker-compose.example.yml`. Without it, apps have to sign in again each time the
   container is replaced. The server doesn't start unless its user can write to `/data`:
   - a folder mounted from the host must belong to user 1001
   - with a `user:` of your own, mount a folder that belongs to that user
   - with `read_only: true`, the volume is required, and `tmpfs: /tmp` for the command that disconnects apps
2. Replace `MCP_AUTH_TOKEN` (`openssl rand -hex 32`): the apps connected so far still hold the old one.
3. Update, and sign in again with each app. If an app doesn't ask for it, remove the connector and add it again.

Scripts that send `MCP_AUTH_TOKEN` to `/mcp` stop working: it is only for signing in now.

### Changes

- Each app gets its own token, which ends after 24 hours and is refreshed by the app. `MCP_AUTH_TOKEN` is never given out.
- One app can be disconnected without the others, with a command in the container: `README.md`, "Connected apps". Apps can
  also end their own access, through `/revoke`.
- Connected apps are kept in a file in `DATA_DIR`, so they stay signed in after a restart.
- Apps that work at the same moment get only their own answers. They used to share one session.

## 0.1.1

### Changes

- Requests to `/mcp` can be 1 MB at most, and the login form accepts ten failed attempts per client address in 15 minutes.
- A wrong token always gets the answer 401.

## 0.1.0

First release with a version and a published image.

### Upgrade notes

- **Replace `MCP_AUTH_TOKEN`** if your server could be reached from the internet, then connect your app again. Sign-in
  had flaws that could give the token to others.
- Building from source needs Node 24.

### Changes

- Sign-in: a login belongs to the app and address that started it, refresh requests are refused, and the login page
  shows where the access goes.
- Release and discovery pages: a grab or request that fails now shows the error. It used to say it had worked.
- Long descriptions in the discovery pages open without stray quotes and backslashes.
- A tool called without a required id is refused; it used to ask the service for "undefined".
- Sign-in limits count per client address when the server is behind a reverse proxy.
- The AniList pages "Trending" and "Popular" show their own lists; both showed the highest scores.
- An unknown genre or watch provider is an error that lists the valid names; it used to be ignored.
- All packages and the Node image updated.
