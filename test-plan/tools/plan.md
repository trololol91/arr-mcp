# Test plan: tools

Every tool that the server offers, and every input of each. How to run it: [../README.md](../README.md).

There are two kinds of test cases:

- **Covered:** unit tests already check it. The test case names them instead of repeating their steps: the file under
  `src/`, and a part of the name of the test. The run looks up whether they exist and passed.
- **Run:** `cases.ts` does it against the running app, over HTTP and signed in like a chat app. The function with the
  number of the test case has the exact calls.

"Asks for" is what the stand-in receives. "Refused" means an error that says what is wrong, and nothing sent to the
service. "Passed on" means that the word reaches the service as it is, which can then refuse it; whether it does is for the
real services. A change is anything but reading. "Empty" means that the service answers without results, which is not an
error.

## Inventory

57 tools with 199 inputs. TC-01 fails when a tool or an input is missing here, or names no test case. TC-02 to TC-07 apply
to all of them on top of the ones listed.

| Tool | Tool as a whole | Inputs |
| --- | --- | --- |
| `sonarr_find_series` | TC-10, TC-37 | `term` TC-10 |
| `sonarr_get_episode` | TC-11 | `seriesId` TC-11; `season` TC-11; `episode` TC-11 |
| `sonarr_get_episode_history` | TC-12, TC-37 | `episodeId` TC-12 |
| `sonarr_delete_episode_file` | TC-13 | `episodeFileId` TC-13 |
| `sonarr_search_episode` | TC-14 | `episodeId` TC-14 |
| `sonarr_blocklist_release` | TC-15 | `historyId` TC-15 |
| `sonarr_add_release_profile` | TC-16 | `ignored` TC-16 |
| `sonarr_delete_release_profile` | TC-17 | `profileId` TC-17 |
| `sonarr_list` | TC-18, TC-37 | `type` TC-18; `days` TC-19, TC-39; `pageSize` TC-33 |
| `sonarr_refresh_series` | TC-20 | `seriesId` TC-20 |
| `sonarr_get_series` | TC-21 | `seriesId` TC-21 |
| `sonarr_update_series` | TC-22 | `seriesId` TC-22; `qualityProfileId` TC-22; `monitored` TC-22; `tags` TC-22, TC-38; `path` TC-22 |
| `sonarr_add_series` | TC-23 | `tvdbId` TC-23; `title` TC-23; `qualityProfileId` TC-25; `rootFolderPath` TC-25; `tags` TC-23; `monitor` TC-24; `seasons` TC-25; `searchOnAdd` TC-34 |
| `sonarr_remove_series` | TC-26 | `seriesId` TC-26; `monitor` TC-27, TC-28; `seasonNumber` TC-28, TC-29; `removeSeries` TC-26; `deleteFiles` TC-26, TC-29 |
| `sonarr_remove_from_queue` | TC-32 | `queueId` TC-32; `blocklist` TC-35; `skipRedownload` TC-36 |
| `sonarr_interactive_search` | TC-30, TC-37 | `episodeId` TC-30 |
| `sonarr_grab_release` | TC-31 | `guid` TC-31; `indexerId` TC-31 |
| `sonarr_interactive_search_ui` | TC-160, TC-168, TC-169 | `episodeId` TC-160 |
| `radarr_find_movie` | TC-40, TC-60 | `term` TC-40 |
| `radarr_get_movie_history` | TC-41, TC-60 | `movieId` TC-41 |
| `radarr_delete_movie_file` | TC-42 | `movieFileId` TC-42 |
| `radarr_search_movie` | TC-43 | `movieId` TC-43 |
| `radarr_blocklist_release` | TC-44 | `historyId` TC-44 |
| `radarr_add_release_profile` | TC-45 | `ignored` TC-45 |
| `radarr_delete_release_profile` | TC-46 | `profileId` TC-46 |
| `radarr_list` | TC-47, TC-60 | `type` TC-47; `days` TC-56; `pageSize` TC-48 |
| `radarr_get_movie` | TC-49 | `movieId` TC-49 |
| `radarr_update_movie` | TC-50 | `movieId` TC-50; `qualityProfileId` TC-50; `monitored` TC-50; `tags` TC-50, TC-61; `path` TC-50; `minimumAvailability` TC-62, TC-63 |
| `radarr_add_movie` | TC-51 | `tmdbId` TC-51; `title` TC-51; `qualityProfileId` TC-57; `rootFolderPath` TC-57; `tags` TC-51; `searchOnAdd` TC-51 |
| `radarr_remove_movie` | TC-52 | `movieId` TC-52; `deleteFiles` TC-52 |
| `radarr_remove_from_queue` | TC-53 | `queueId` TC-53; `blocklist` TC-58; `skipRedownload` TC-59 |
| `radarr_interactive_search` | TC-54, TC-60 | `movieId` TC-54 |
| `radarr_grab_release` | TC-55 | `guid` TC-55; `indexerId` TC-55 |
| `radarr_interactive_search_ui` | TC-161, TC-168, TC-169 | `movieId` TC-161 |
| `qbt_list_torrents` | TC-70, TC-80 | `filter` TC-74, TC-75, TC-76, TC-83, TC-84 |
| `qbt_delete_torrent` | TC-71 | `hash` TC-71, TC-78, TC-79, TC-82; `deleteFiles` TC-71, TC-77 |
| `qbt_sync_vpn_port` | TC-72 | none |
| `qbt_add_torrent` | TC-73 | `url` TC-73; `savePath` TC-73; `category` TC-73; `paused` TC-73, TC-81 |
| `seerr_search` | TC-85, TC-103 | `query` TC-85; `page` TC-98 |
| `seerr_get_requests` | TC-86, TC-103 | `filter` TC-99, TC-101, TC-102; `pageSize` TC-100 |
| `seerr_request` | TC-87, TC-88 | `tmdbId` TC-87, TC-88; `mediaType` TC-87, TC-88, TC-97; `seasons` TC-88 |
| `seerr_approve_request` | TC-89 | `requestId` TC-89 |
| `seerr_decline_request` | TC-90 | `requestId` TC-90 |
| `seerr_discover` | TC-91, TC-103 | `type` TC-91, TC-92; `page` TC-92 |
| `seerr_recommendations` | TC-93, TC-103 | `tmdbId` TC-93; `mediaType` TC-93, TC-97; `page` TC-93 |
| `seerr_get_overview` | TC-94 | `tmdbId` TC-94; `mediaType` TC-94, TC-97 |
| `seerr_get_ratings` | TC-95 | `tmdbId` TC-95; `mediaType` TC-95, TC-97 |
| `seerr_request_by_title` | TC-96 | `title` TC-96; `altTitle` TC-96 |
| `anilist_discover` | TC-110, TC-120 | `type` TC-110, TC-111; `season` TC-111, TC-121; `year` TC-111; `page` TC-111; `perPage` TC-110 |
| `anilist_search` | TC-112, TC-120 | `query` TC-112; `page` TC-117; `perPage` TC-118 |
| `anilist_get_description` | TC-113 | `id` TC-113 |
| `anilist_ui_page` | TC-114, TC-120 | `type` TC-114, TC-116; `page` TC-114; `query` TC-115, TC-116; `season` TC-114, TC-116; `year` TC-114, TC-116; `sort` TC-115, TC-119 |
| `anilist_discover_ui` | TC-164, TC-165, TC-169 | `type` TC-164; `page` TC-164; `query` TC-164, TC-165; `season` TC-164; `year` TC-164, TC-165 |
| `tmdb_discover_page` | TC-133, TC-147, TC-149, TC-150 | `type` TC-133, TC-136, TC-137; `page` TC-133, TC-143; `genres` TC-143; `exclude_genres` TC-143; `genre_match` TC-143, TC-145; `countries` TC-143; `exclude_countries` TC-143; `min_rating` TC-143; `max_rating` TC-143, TC-146; `min_votes` TC-134, TC-143; `original_language` TC-143; `runtime_gte` TC-143; `runtime_lte` TC-143, TC-146; `watch_providers` TC-143; `watch_region` TC-143; `certification` TC-135, TC-143; `certification_country` TC-135, TC-143; `sort_by` TC-134, TC-143, TC-148; `year` TC-143; `year_gte` TC-143; `year_lte` TC-143 |
| `tmdb_discover_movie` | TC-130, TC-147 | `year` TC-130; `year_gte` TC-130; `year_lte` TC-130; `genres` TC-130, TC-131; `exclude_genres` TC-130, TC-131; `genre_match` TC-130, TC-145; `countries` TC-130; `exclude_countries` TC-130; `min_rating` TC-130; `max_rating` TC-130, TC-146; `min_votes` TC-130; `original_language` TC-130; `runtime_gte` TC-130; `runtime_lte` TC-130, TC-146; `watch_providers` TC-130, TC-131; `watch_region` TC-141; `certification` TC-130; `certification_country` TC-140; `sort_by` TC-130, TC-148; `page` TC-130 |
| `tmdb_discover_tv` | TC-132, TC-142, TC-147 | `year` TC-132, TC-142; `year_gte` TC-132, TC-142; `year_lte` TC-132, TC-142; `genres` TC-132, TC-142; `exclude_genres` TC-142; `genre_match` TC-142, TC-145; `countries` TC-142; `exclude_countries` TC-142; `min_rating` TC-142; `max_rating` TC-142, TC-146; `min_votes` TC-142; `original_language` TC-142; `runtime_gte` TC-142; `runtime_lte` TC-142, TC-146; `watch_providers` TC-142; `watch_region` TC-142; `sort_by` TC-142, TC-148; `page` TC-142 |
| `tmdb_discover_ui` | TC-162, TC-169 | `type` TC-162, TC-163; `page` TC-166; `genres` TC-167; `exclude_genres` TC-167; `genre_match` TC-145, TC-167; `countries` TC-167; `exclude_countries` TC-167; `min_rating` TC-163, TC-167; `max_rating` TC-146, TC-167; `min_votes` TC-167; `original_language` TC-167; `runtime_gte` TC-167; `runtime_lte` TC-146, TC-167; `watch_providers` TC-167; `watch_region` TC-167; `certification` TC-167; `certification_country` TC-167; `sort_by` TC-148, TC-167; `year` TC-167; `year_gte` TC-167; `year_lte` TC-167 |

## All tools

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-01 | The inventory above | `tools/list`, and compare | The same tools with the same inputs, and each names a test case of this plan |
| TC-02 | No sign-in | `tools/call` for every tool without a token, with a wrong one, and with `MCP_AUTH_TOKEN` itself | 401 each time, and no service is asked for anything |
| TC-09 | A service answers 200 with a web page, like a login page in front of it | One reading tool per service | An error that names the service, without the page, the service's address or its key |

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-03 | Every input: left out although it is required, or of the wrong type | `tools/all-tools.spec.ts`: " refuses wrong and missing arguments before any request" |
| TC-04 | An argument that the tool doesn't have | `tools/all-tools.spec.ts`: " refuses an argument that it does not have" |
| TC-05 | A service answers with an error, for every tool | `tools/all-tools.spec.ts`: " reports an error status" |
| TC-06 | A service answers the first question, but the change fails | `tools/all-tools.spec.ts`: " reports a change that fails" |
| TC-07 | A service is down, for every tool | `tools/all-tools.spec.ts`: " reports that it is down" |
| TC-08 | A service answers a change without a text | `services/clients.spec.ts`: "API clients sends bodies as JSON and accepts an empty answer", `services/clients.spec.ts`: "API clients qBittorrent answers a change with JSON, text or nothing" |
| TC-170 | A service answers a question with nothing, or with a plain text | `services/clients.spec.ts`: " when it answers a question with nothing", `services/clients.spec.ts`: " when it answers a question with a plain text" |
| TC-171 | A service answers a question or a change with a web page: the whole error | `services/clients.spec.ts`: " when it answers a question with a web page", `services/clients.spec.ts`: " when it answers a change with a web page" |

## Sonarr

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-10 | `sonarr_find_series` | `tools/all-tools.spec.ts`: "valid arguments sonarr_find_series {" |
| TC-11 | `sonarr_get_episode`: found and not found | `tools/library.spec.ts`: "sonarr_get_episode finds the episode or says which one is missing" |
| TC-12 | `sonarr_get_episode_history` | `tools/all-tools.spec.ts`: "valid arguments sonarr_get_episode_history {" |
| TC-13 | `sonarr_delete_episode_file` | `tools/all-tools.spec.ts`: "valid arguments sonarr_delete_episode_file {" |
| TC-14 | `sonarr_search_episode` | `tools/all-tools.spec.ts`: "valid arguments sonarr_search_episode {" |
| TC-15 | `sonarr_blocklist_release` | `tools/all-tools.spec.ts`: "valid arguments sonarr_blocklist_release {" |
| TC-16 | `sonarr_add_release_profile` | `tools/all-tools.spec.ts`: "valid arguments sonarr_add_release_profile {" |
| TC-17 | `sonarr_delete_release_profile` | `tools/all-tools.spec.ts`: "valid arguments sonarr_delete_release_profile {" |
| TC-18 | `sonarr_list`: every type, and an unknown one | `tools/all-tools.spec.ts`: "valid arguments sonarr_list {", `tools/requests.spec.ts`: "requests sonarr_list refuses an unknown type" |
| TC-19 | `sonarr_list`: `days`, given and by default | `tools/requests.spec.ts`: "requests uses the given number of days", `tools/requests.spec.ts`: "requests sonarr calendar covers" |
| TC-20 | `sonarr_refresh_series`: one series and all | `tools/all-tools.spec.ts`: "valid arguments sonarr_refresh_series {" |
| TC-21 | `sonarr_get_series` | `tools/all-tools.spec.ts`: "valid arguments sonarr_get_series {" |
| TC-22 | `sonarr_update_series`: each setting, and an unknown tag | `tools/library.spec.ts`: "updating sonarr_update_series changes only what was given" |
| TC-23 | `sonarr_add_series`: only what is required, and something missing | `tools/library.spec.ts`: "adding adds a series with the first profile and folder", `tools/library.spec.ts`: "adding sonarr_add_series adds nothing when something is missing" |
| TC-24 | `sonarr_add_series`: `monitor`, each word and an unknown one | `tools/library.spec.ts`: "adding sends the monitor preset", `tools/library.spec.ts`: "adding refuses the unknown monitor value" |
| TC-25 | `sonarr_add_series`: `seasons`, with a profile and a folder | `tools/library.spec.ts`: "adding monitors only the seasons asked for" |
| TC-26 | `sonarr_remove_series`: the whole series, with and without its files | `tools/library.spec.ts`: "sonarr_remove_series removes the whole series with removeSeries", `tools/library.spec.ts`: "sonarr_remove_series refuses a call that does not say what to do", `tools/library.spec.ts`: "sonarr_remove_series refuses removeSeries with" |
| TC-27 | `sonarr_remove_series`: `monitor` for the series, each word and an unknown one | `tools/library.spec.ts`: "sonarr_remove_series preset", `tools/library.spec.ts`: "sonarr_remove_series refuses the monitor value" |
| TC-28 | `sonarr_remove_series`: `monitor` for one season, also season 0 and an unknown one | `tools/library.spec.ts`: "sonarr_remove_series changes one season", `tools/library.spec.ts`: "sonarr_remove_series refuses monitor" |
| TC-29 | `sonarr_remove_series`: the files of one season, also season 0, none, and kept | `tools/library.spec.ts`: "sonarr_remove_series deletes the files of one season only", `tools/library.spec.ts`: "sonarr_remove_series says that the files of a season are kept" |
| TC-30 | `sonarr_interactive_search` | `tools/requests.spec.ts`: "requests leaves rejected releases out of the interactive searches" |
| TC-31 | `sonarr_grab_release` | `tools/all-tools.spec.ts`: "valid arguments sonarr_grab_release {" |
| TC-32 | `sonarr_remove_from_queue`: only `queueId` | `tools/all-tools.spec.ts`: "valid arguments sonarr_remove_from_queue {" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-33 | `sonarr_list`: `pageSize` | `type` missing, `pageSize` 1 | Asks for 1 result |
| TC-34 | `sonarr_add_series`: `searchOnAdd` | Add a series with `searchOnAdd` false | The series is added without a search for episodes |
| TC-35 | `sonarr_remove_from_queue`: `blocklist` | `blocklist` true | Asks to remove and blocklist; `skipRedownload` stays false |
| TC-36 | `sonarr_remove_from_queue`: `skipRedownload` | `skipRedownload` true | Asks not to download again; `blocklist` stays false |
| TC-37 | Empty lists | `sonarr_find_series`, `sonarr_get_episode_history`, `sonarr_interactive_search`, and `sonarr_list` with each type | The empty list, no error |
| TC-38 | `sonarr_update_series`: remove all `tags` | `tags` [] for a series with tags | Saved without tags, everything else as it was |
| TC-39 | `sonarr_list`: `days` at its smallest | `type` calendar, `days` 0 | A calendar that ends when it starts, not the default 7 days |

## Radarr

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-40 | `radarr_find_movie` | `tools/all-tools.spec.ts`: "valid arguments radarr_find_movie {" |
| TC-41 | `radarr_get_movie_history` | `tools/all-tools.spec.ts`: "valid arguments radarr_get_movie_history {" |
| TC-42 | `radarr_delete_movie_file` | `tools/all-tools.spec.ts`: "valid arguments radarr_delete_movie_file {" |
| TC-43 | `radarr_search_movie` | `tools/all-tools.spec.ts`: "valid arguments radarr_search_movie {" |
| TC-44 | `radarr_blocklist_release` | `tools/all-tools.spec.ts`: "valid arguments radarr_blocklist_release {" |
| TC-45 | `radarr_add_release_profile` | `tools/all-tools.spec.ts`: "valid arguments radarr_add_release_profile {" |
| TC-46 | `radarr_delete_release_profile` | `tools/all-tools.spec.ts`: "valid arguments radarr_delete_release_profile {" |
| TC-47 | `radarr_list`: every type, and an unknown one | `tools/all-tools.spec.ts`: "valid arguments radarr_list {", `tools/requests.spec.ts`: "requests radarr_list refuses an unknown type" |
| TC-48 | `radarr_list`: `pageSize` | `tools/all-tools.spec.ts`: "valid arguments radarr_list {"type":"missing","pageSize":5}" |
| TC-49 | `radarr_get_movie` | `tools/all-tools.spec.ts`: "valid arguments radarr_get_movie {" |
| TC-50 | `radarr_update_movie`: each setting, and an unknown tag | `tools/library.spec.ts`: "updating radarr_update_movie changes only what was given" |
| TC-51 | `radarr_add_movie`: required inputs, `searchOnAdd`, and something missing | `tools/library.spec.ts`: "adding adds a movie, with or without a search", `tools/library.spec.ts`: "adding radarr_add_movie adds nothing when something is missing" |
| TC-52 | `radarr_remove_movie`: with and without its files | `tools/all-tools.spec.ts`: "valid arguments radarr_remove_movie {" |
| TC-53 | `radarr_remove_from_queue`: only `queueId` | `tools/all-tools.spec.ts`: "valid arguments radarr_remove_from_queue {" |
| TC-54 | `radarr_interactive_search` | `tools/requests.spec.ts`: "requests leaves rejected releases out of the interactive searches" |
| TC-55 | `radarr_grab_release` | `tools/all-tools.spec.ts`: "valid arguments radarr_grab_release {" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-56 | `radarr_list`: `days` | `type` calendar, `days` 3 | A calendar of 3 days, not the default 30 |
| TC-57 | `radarr_add_movie`: `qualityProfileId` and `rootFolderPath` | Add a movie with both | The movie is added with these, not with the first ones of Radarr |
| TC-58 | `radarr_remove_from_queue`: `blocklist` | `blocklist` true | Asks to remove and blocklist; `skipRedownload` stays false |
| TC-59 | `radarr_remove_from_queue`: `skipRedownload` | `skipRedownload` true | Asks not to download again; `blocklist` stays false |
| TC-60 | Empty lists | `radarr_find_movie`, `radarr_get_movie_history`, `radarr_interactive_search`, and `radarr_list` with each type | The empty list, no error |
| TC-61 | `radarr_update_movie`: remove all `tags` | `tags` [] for a movie with tags | Saved without tags, everything else as it was |
| TC-62 | `radarr_update_movie`: `minimumAvailability` | `released` | Saved with it, everything else as it was |
| TC-63 | `radarr_update_movie`: a `minimumAvailability` that doesn't exist | `relesed` | Refused, or passed on |

## qBittorrent

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-70 | `qbt_list_torrents` without a filter | `tools/all-tools.spec.ts`: "valid arguments qbt_list_torrents {" |
| TC-71 | `qbt_delete_torrent`: keeps the files unless told otherwise | `tools/all-tools.spec.ts`: "valid arguments qbt_delete_torrent {"hash":"0123456789abcdef0123456789abcdef01234567"}" |
| TC-72 | `qbt_sync_vpn_port`, also without a port. It reads a fixed file outside the project, so it is never run on a computer that may have the real one | `tools/all-tools.spec.ts`: "valid arguments qbt_sync_vpn_port {", `tools/requests.spec.ts`: "requests changes nothing when the VPN port file is missing or has no port" |
| TC-73 | `qbt_add_torrent`: only `url`, and with every input. `paused` sends the field of version 4 (`paused`) and the one of version 5 (`stopped`) | `tools/all-tools.spec.ts`: "valid arguments qbt_add_torrent {" |
| TC-77 | `qbt_delete_torrent`: `deleteFiles` | `tools/all-tools.spec.ts`: "valid arguments qbt_delete_torrent {"hash":"0123456789abcdef0123456789abcdef01234567","deleteFiles":true}" |
| TC-78 | `qbt_delete_torrent`: the word that means every torrent to qBittorrent is refused, also with `deleteFiles` | `tools/requests.spec.ts`: "qbt_delete_torrent refuses the word for every torrent before any request", `tools/all-tools.spec.ts`: "qbt_delete_torrent answers the word for every torrent with an error" |
| TC-79 | `qbt_delete_torrent`: more than one torrent, or none, is refused, also with `deleteFiles` | `tools/requests.spec.ts`: "qbt_delete_torrent refuses two hashes before any request", `tools/requests.spec.ts`: "qbt_delete_torrent refuses an empty hash before any request" |
| TC-82 | `qbt_delete_torrent`: anything else but 40 hexadecimal characters is refused, such as the long hash of a version 2 torrent; capital letters are fine | `tools/requests.spec.ts`: "qbt_delete_torrent refuses a hash that is too short before any request", `tools/requests.spec.ts`: "qbt_delete_torrent refuses a hash with something after it before any request", `tools/requests.spec.ts`: "qbt_delete_torrent refuses a letter that is not hexadecimal before any request", `tools/requests.spec.ts`: "qbt_delete_torrent refuses the long hash of a version 2 torrent before any request", `tools/requests.spec.ts`: "qbt_delete_torrent takes a hash in capital letters" |
| TC-83 | `qbt_list_torrents`: `paused` and `stopped` become the word that the version knows; other words are passed on without asking for the version | `tools/requests.spec.ts`: "qbt_list_torrents asks v", `tools/requests.spec.ts`: "qbt_list_torrents passes on other filters without asking for the version", `tools/all-tools.spec.ts`: "valid arguments qbt_list_torrents {"filter":"paused"}" |
| TC-84 | `qbt_list_torrents`: `paused`, when the answer to the question for the version is none | `tools/requests.spec.ts`: "qbt_list_torrents gives no list when the version is" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-74 | `qbt_list_torrents`: `filter` | Each word that its description names, with version 4 and with version 5 | Asks for this filter; for `paused` and `stopped` with the word of the version: `paused` for 4, `stopped` for 5 |
| TC-75 | `qbt_list_torrents`: a `filter` that doesn't exist | `stoped` | Refused, or passed on |
| TC-76 | `qbt_list_torrents`: a `filter` with characters that mean something in an address | `all&hashes=x` | Refused, or passed on as one value |
| TC-80 | Empty list | `qbt_list_torrents` | The empty list, no error |
| TC-81 | `qbt_add_torrent`: `paused` false | Add a torrent with it | Added without asking for a pause |

## Seerr

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-85 | `seerr_search` | `tools/all-tools.spec.ts`: "valid arguments seerr_search {" |
| TC-86 | `seerr_get_requests` without inputs | `tools/all-tools.spec.ts`: "valid arguments seerr_get_requests {" |
| TC-87 | `seerr_request`: a movie | `tools/all-tools.spec.ts`: "valid arguments seerr_request {"tmdbId":5,"mediaType":"movie"}" |
| TC-88 | `seerr_request`: a show, single `seasons`, and none | `tools/seerr.spec.ts`: "requests that look something up first finds the TVDB id", `tools/seerr.spec.ts`: "requests that look something up first refuses seasons of a movie" |
| TC-89 | `seerr_approve_request` | `tools/all-tools.spec.ts`: "valid arguments seerr_approve_request {" |
| TC-90 | `seerr_decline_request` | `tools/all-tools.spec.ts`: "valid arguments seerr_decline_request {" |
| TC-91 | `seerr_discover`: every type, without what is on the blocklist | `tools/seerr.spec.ts`: "discovery trending", `tools/seerr.spec.ts`: "discovery popular_movies", `tools/seerr.spec.ts`: "discovery popular_tv", `tools/seerr.spec.ts`: "discovery upcoming" |
| TC-92 | `seerr_discover`: `page`, and an unknown type | `tools/seerr.spec.ts`: "discovery gives the asked page, and refuses an unknown type" |
| TC-93 | `seerr_recommendations`: movie, show and `page` | `tools/all-tools.spec.ts`: "valid arguments seerr_recommendations {" |
| TC-94 | `seerr_get_overview`: with a text and without | `tools/seerr.spec.ts`: "details gives the overview, or an empty text" |
| TC-95 | `seerr_get_ratings`: with ratings and without | `tools/seerr.spec.ts`: "details treats missing ratings as none", `tools/seerr.spec.ts`: "details counts only the status 404 as no ratings" |
| TC-96 | `seerr_request_by_title`: first title, second title, and not found | `tools/seerr.spec.ts`: "requests that look something up first tries the second title" |
| TC-97 | A `mediaType` that doesn't exist, for the four tools that have it | `tools/seerr.spec.ts`: " refuses anything but movie and tv" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-98 | `seerr_search`: `page` | `page` 2 | Asks for page 2 |
| TC-99 | `seerr_get_requests`: `filter` | Each word that its description names | Asks for this filter |
| TC-100 | `seerr_get_requests`: `pageSize` | `pageSize` 1 | Asks for 1 result |
| TC-101 | `seerr_get_requests`: a `filter` that doesn't exist | `pendin` | Refused, or passed on |
| TC-102 | `seerr_get_requests`: a `filter` with characters that mean something in an address | `all&take=1` | Refused, or passed on as one value |
| TC-103 | Empty lists | `seerr_search`, `seerr_get_requests`, `seerr_recommendations`, and `seerr_discover` with each type | The empty list, no error |

## AniList

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-110 | `anilist_discover`: every type, and 50 results at most | `tools/anilist.spec.ts`: "lists trending sorts by", `tools/anilist.spec.ts`: "lists popular sorts by", `tools/anilist.spec.ts`: "lists seasonal sorts by" |
| TC-111 | `anilist_discover`: `season`, `year` and `page`, also where they can't be used | `tools/anilist.spec.ts`: "lists seasonal takes a season and a year", `tools/anilist.spec.ts`: "lists refuses an unknown type" |
| TC-112 | `anilist_search`: with recommendations | `tools/anilist.spec.ts`: "lists search adds the recommendations" |
| TC-113 | `anilist_get_description`: with a text and without | `tools/anilist.spec.ts`: "removes markup from a description" |
| TC-114 | `anilist_ui_page`: `page`, `season` and `year` | `tools/anilist.spec.ts`: "anilist_ui_page trending gives short items", `tools/anilist.spec.ts`: "anilist_ui_page passes the season and the sort order on" |
| TC-115 | `anilist_ui_page`: `sort` and `query` | `tools/anilist.spec.ts`: "anilist_ui_page search is sorted by" |
| TC-116 | `anilist_ui_page`: an option of another type, no query, an unknown type | `tools/anilist.spec.ts`: "anilist_ui_page query is refused", `tools/anilist.spec.ts`: "anilist_ui_page season is refused", `tools/anilist.spec.ts`: "anilist_ui_page year is refused", `tools/anilist.spec.ts`: "anilist_ui_page refuses a search without a query" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-117 | `anilist_search`: `page` | `page` 2 | Asks for page 2 |
| TC-118 | `anilist_search`: `perPage` and its limit | 1, 50 and 51 | Asks for 1, 50 and 50 results |
| TC-119 | `anilist_ui_page`: a `sort` that doesn't exist | `titel` | Refused, or passed on |
| TC-120 | Empty lists | `anilist_discover` and `anilist_ui_page` with each type, and `anilist_search` | The empty list, no error |
| TC-121 | `anilist_discover`: a `season` that doesn't exist | `AUTUMN` | Refused, or passed on |

## TMDB

What each filter must become in the question to TMDB, for TC-142, TC-143 and TC-167. The filter is the only difference to
the same call without it.

| Filter | Value | Movies | TV shows, where different |
| --- | --- | --- | --- |
| genres | two names, one in lower case | `with_genres`, the ids with a comma | |
| exclude_genres | one name | `without_genres` | |
| genre_match | any, all, with two genres | `with_genres` with `\|`, or with a comma | |
| countries | two codes | `with_origin_country`, with a comma | |
| exclude_countries | two codes | `without_origin_country`, with a comma | |
| min_rating, max_rating | 6.5, 9 | `vote_average.gte`, `vote_average.lte` | |
| min_votes | 0, 10 | `vote_count.gte` | |
| original_language | ja | `with_original_language` | |
| runtime_gte, runtime_lte | 80, 120 | `with_runtime.gte`, `with_runtime.lte` | |
| watch_providers | two names | `with_watch_providers` with `\|`, `watch_region` US | |
| watch_region | CA, with a provider | `watch_region` CA | |
| certification | PG | `certification`, `certification_country` US | the tool refuses it |
| certification_country | CA, with a certification | `certification_country` CA | the tool refuses it |
| sort_by | vote_average.desc | `sort_by` | |
| year | 2020 | `primary_release_year` | `first_air_date_year` |
| year_gte, year_lte | 2019, 2021 | `primary_release_date.gte` 2019-01-01, `.lte` 2021-12-31 | `first_air_date.gte`, `.lte` |
| page | 2 | `page` | |

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-130 | `tmdb_discover_movie`: every filter but the two of TC-140 and TC-141 | `tools/tmdb.spec.ts`: "tmdb_discover_movie turns every filter into a TMDB parameter" |
| TC-131 | An unknown genre or provider | `tools/tmdb.spec.ts`: "tmdb_discover_movie refuses an unknown genre or provider" |
| TC-132 | `tmdb_discover_tv`: `genres` and years | `tools/tmdb.spec.ts`: "tmdb_discover_tv uses the air dates" |
| TC-133 | `tmdb_discover_page`: every type, `page`, and an unknown type | `tools/tmdb.spec.ts`: "tmdb_discover_page trending", `tools/tmdb.spec.ts`: "tmdb_discover_page popular", `tools/tmdb.spec.ts`: "tmdb_discover_page upcoming", `tools/tmdb.spec.ts`: "tmdb_discover_page airing", `tools/tmdb.spec.ts`: "tmdb_discover_page top_rated", `tools/tmdb.spec.ts`: "tmdb_discover_page works without Seerr" |
| TC-134 | `tmdb_discover_page`: `sort_by` and `min_votes` | `tools/tmdb.spec.ts`: "tmdb_discover_page answers with the chosen order" |
| TC-135 | `tmdb_discover_page`: a content rating, for movies only | `tools/tmdb.spec.ts`: "tmdb_discover_page takes a content rating for movies only" |
| TC-136 | `tmdb_discover_page`: a filter for a list that has none | `tools/tmdb.spec.ts`: "tmdb_discover_page trending refuses filters", `tools/tmdb.spec.ts`: "tmdb_discover_page top_rated_tv refuses filters" |
| TC-137 | `tmdb_discover_page`: the dates of upcoming and airing | `tools/tmdb.spec.ts`: "tmdb_discover_page limits upcoming and airing to dates around today" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-140 | `tmdb_discover_movie`: `certification_country` | CA, with a certification | Asks with this country |
| TC-141 | `tmdb_discover_movie`: `watch_region` | NZ, with a provider | Looks up the providers of this country and asks with it |
| TC-142 | `tmdb_discover_tv`: every filter on its own, and `page` | One call per row of the table above | As in the table |
| TC-143 | `tmdb_discover_page`: every filter on its own, and `page` | The same, for a list of movies and one of shows | As in the table |
| TC-145 | A `genre_match` that doesn't exist, for the four tools that have it | `some`, with two genres | Refused |
| TC-146 | A highest value of 0, for the four tools | `max_rating` 0; `runtime_lte` 0 | Asks TMDB with the 0, or refused: a list that looks filtered but isn't would mislead |
| TC-147 | Empty lists | `tmdb_discover_movie`, `tmdb_discover_tv`, and `tmdb_discover_page` with each type | The empty list, no error |
| TC-148 | A `sort_by` that doesn't exist, for the four tools | `popularty.desc` | Refused, or passed on |
| TC-149 | `tmdb_discover_page`: a title without a date | One with an empty date, one without the field | Both without a year |
| TC-150 | `tmdb_discover_page`: a title released on 1 January | A server whose time zone is behind UTC | The year of the date |

## Tools that open a page

What the pages themselves do belongs to the plan for the pages.

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-160 | `sonarr_interactive_search_ui` | `server.spec.ts`: "UI tools sonarr releases are short and leave out rejected ones", `server.spec.ts`: "UI tools serves the page that each UI tool names" |
| TC-161 | `radarr_interactive_search_ui` | `server.spec.ts`: "UI tools radarr releases are short and leave out rejected ones" |
| TC-162 | `tmdb_discover_ui`: every type | `tools/all-tools.spec.ts`: "valid arguments tmdb_discover_ui {" |
| TC-163 | `tmdb_discover_ui`: a filter, and one for a list that has none | `server.spec.ts`: "UI tools TMDB pages use the filters", `server.spec.ts`: "UI tools tmdb_discover_ui refuses" |
| TC-164 | `anilist_discover_ui`: every type with its options, and `page` | `server.spec.ts`: "UI tools the AniList" |
| TC-165 | `anilist_discover_ui`: an option of another type, and a search without a query | `server.spec.ts`: "UI tools anilist_discover_ui refuses" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-166 | `tmdb_discover_ui`: `page` | `page` 2, for each type | Asks for page 2 |
| TC-167 | `tmdb_discover_ui`: every filter on its own | One call per row of the table under TMDB, for movies and shows | As in the table |
| TC-168 | The release pages show 50 releases at most | 49, 50 and 51 releases | 49, 50 and 50, the first ones |
| TC-169 | Empty lists | All four, the TMDB and AniList ones with each type | The empty list, no error |
