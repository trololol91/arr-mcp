# Test plan: real services

What stand-ins can't show. Only the owner of a server can do this, by hand, with the real services and a real chat app.
It is part of every release: see "Releases" in [README.md](../../README.md).

- Nothing here runs by script, and no agent runs it.
- "Grab" and "Request" act for real, and so do most tools. Only do what the steps say.
- Note the results in the release pull request, which is public: only the number of the test case, whether it passed, and
  the versions of the services. No screenshots, titles, names or addresses.

## Before every release

Use an image built from `main`, and note its commit.

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-01 | Updating. Do this one before anything else | Update a server to which an app is connected that wasn't used for more than a day, so that it has to refresh its token. Use the app | It still works, unless the "Upgrade notes" in `CHANGELOG.md` say otherwise |
| TC-02 | Sign in with a real chat app | Remove the connector, add it again, enter the access token | The login page shows where the login goes. The app is connected |
| TC-03 | Every service answers | In the chat app: `sonarr_list`, `radarr_list`, `qbt_list_torrents`, `seerr_get_requests`, `tmdb_discover_movie`, `anilist_discover`. They only read | Each gives a list that fits the service |
| TC-04 | The pages, on a phone and on a computer, in light and in dark | Open `sonarr_interactive_search_ui` and `radarr_interactive_search_ui` for an episode and a movie that have releases, `tmdb_discover_ui` and `anilist_discover_ui`. Don't click "Grab" or "Request" | Everything can be read, pictures load, and the page has the theme of the chat app |

## After a change to what is sent to a service, or a new major version of it

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-10 | TMDB sorts as asked | On the page of `tmdb_discover_ui`, for popular movies and for popular shows: click each sort button | The years and the ratings fit the order |
| TC-11 | AniList sorts as asked | The same with `anilist_discover_ui` for a season | The scores, titles and episodes fit the order |
| TC-12 | A word that a service doesn't know, in a call that only reads | `qbt_list_torrents` with the filter `stoped`, `seerr_get_requests` with `pendin`, `anilist_discover` with the season `AUTUMN`, `tmdb_discover_movie` with the order `popularty.desc` | An error that says so. A list that ignores the word is a finding: the app passes these words on (TC-75, TC-101, TC-121 and TC-148 of [the tools](../tools/plan.md)) |
| TC-13 | The same, in a call that changes something | `radarr_update_movie` with the `minimumAvailability` `relesed`, for a movie that may change. Look at the movie in Radarr, and set it back if needed | An error, and the movie is as it was (TC-63 of the tools) |
| TC-14 | A torrent that has to wait | `qbt_add_torrent` with `paused`, for a torrent that you may have and may delete. Look at it in qBittorrent, then delete it | It doesn't start, in version 4 and in version 5 (#81) |
| TC-15 | The torrents that wait | `qbt_list_torrents` with the filter `paused`, while one torrent waits and another one doesn't. It only reads | Only torrents that wait, in version 4 and in version 5. All torrents would mean that the version doesn't know the word (#81) |
| TC-16 | The torrents with an error | `qbt_list_torrents` with the filter `errored`, while at least one torrent has no error. It only reads | Only torrents with an error, or an empty list. All torrents would mean that the version doesn't know the word (#81) |

A fault found here gets an issue, and a test if one can catch it.
