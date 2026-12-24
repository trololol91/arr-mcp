# Changelog

One section per release, newest first. Pull requests add their line under "Unreleased"; the release pull request
renames that heading to the version and starts a new one. Put what someone must do when updating first, under
"Upgrade notes".

## Unreleased

### Changes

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
