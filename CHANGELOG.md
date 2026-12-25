# Changelog

One section per release, newest first. Pull requests add their line under "Unreleased"; the release pull request
renames that heading to the version and starts a new one. Put what someone must do when updating first, under
"Upgrade notes".

## Unreleased

### Changes

- A tool refuses an argument that it doesn't have, and names it. Before, a misspelled argument was ignored and the tool
  ran with its defaults, which for some tools means deleting files (#35).
- The login page also says where the login goes when that is not a website: it shows the whole address that opens the app.
  Apps can't register `file:` and `blob:` return addresses any more (#19).
- `seerr_get_ratings` answers "no ratings" only when Seerr says so with the status 404. Before, any error with `404` in
  its text, such as one for the id 14043, was hidden that way too (#38).
- `seerr_request_by_tmdb`, `seerr_get_overview` and `seerr_get_ratings` refuse a `mediaType` other than `movie` and `tv`.
  Before, anything but `movie` counted as TV, so `Movie` requested the show with the movie's id (#36).
- `sonarr_remove_series` says that nothing was deleted when `deleteFiles` is `false` for a season; it used to answer
  "Deleted". It also refuses an unknown `monitor` value, such as `nonee`, which looked like a success before (#37).
- When a service can't be reached, the answer names it and says why, such as "Sonarr can't be reached (ECONNREFUSED)".
  When the connection breaks before the answer, it says that the request may have been carried out. Before, both were
  only "fetch failed" (#39).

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
