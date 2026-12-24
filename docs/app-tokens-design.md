# Design: each connected app gets its own token

For issue #6. Not built yet: this page describes the plan. When it is done, `ARCHITECTURE.md` describes the result.

## Summary

- **Sign-in** still asks for `MCP_AUTH_TOKEN`, but the app gets its own random access token and refresh token.
- **Storage:** the server keeps only hashes of these tokens, in one small file on a volume.
- **Sessions:** `/mcp` stops using them. Each request is answered on its own, so answers can't get mixed up.
- **Disconnecting:** a command in the container lists the connected apps and disconnects one.

## How it works today

1. The app registers at `/register`. Anyone can do this, and it proves nothing.
2. `/authorize` shows the login page, where the user enters `MCP_AUTH_TOKEN`.
3. The app exchanges a one-time code (with PKCE) for a token, which is `MCP_AUTH_TOKEN` itself. It never expires, and
   refresh requests are refused.
4. The session ID is derived from the token, so all apps share one session. Two requests with the same number at the same
   moment can receive each other's answers.
5. Registrations, logins and codes are only in memory. Apps survive a restart only because the token never changes.

## Tokens

| | Access token | Refresh token |
|---|---|---|
| Value | 32 random bytes | 32 random bytes |
| Valid for | 24 hours | 90 days, starting again at each refresh |
| Used for | `/mcp` | `/token`, only by the app it was given to |

**Connection.** Each finished sign-in creates one, with its own ID, app name, return address, dates and tokens. An app that
reaches the server through one backend from several devices shows as one connection.

**Lifetimes.** Every request checks the stored list, so disconnecting works at once whatever the lifetime. A shorter one
would mainly add refreshes, and [some users report](https://github.com/anthropics/claude-ai-mcp/issues/228) that these
don't always happen. An app that isn't used for 90 days signs in again.

**Refresh.** Each refresh gives a new pair, as
[Claude's connector docs](https://claude.com/docs/connectors/building/authentication) ask of servers like this one.

- The old refresh token works until 60 seconds after the new pair is first used. A lost answer, or two refreshes at the
  same moment, therefore don't sign the app out.
- If it is used after that, it counts as stolen: the connection is removed and the answer is `invalid_grant`.

**Expired or unknown tokens** always get `401`, with the `WWW-Authenticate` header that points to the sign-in details. An app
needs this answer to know that it must refresh or sign in.

**App secrets.** Every app is registered as a public client (`token_endpoint_auth_method: none`), whatever it asked for, so
there are no app secrets to store. PKCE and the changing refresh tokens protect it.

## Storage

- **File:** `connections.json` in `DATA_DIR` (default `/data`), readable only by the server's user. The image creates the
  folder, and the compose example gets a named volume.
- **Hashes:** HMAC-SHA256 of the token, with `MCP_AUTH_TOKEN` as the key. Replacing `MCP_AUTH_TOKEN` therefore still signs
  every app out, as `SECURITY.md` promises. The old entries stay in the list until they expire or are disconnected.
- **Writing:** to a temporary file, then renamed. A token is sent only after it is saved. "Last used" is saved at most once
  an hour.
- **Registrations** are saved only once a sign-in is finished, so strangers can't fill the file or push out a connected app.
- **Problems:** if the file is damaged or the folder isn't writable, the server stops with a clear message.
- **Backups:** restoring an old copy of the file can bring back an app that was disconnected since. Check the list after it.

SQLite would also work, but it is more than a handful of records written by one process needs.

The store and the refresh rules import nothing from the MCP SDK, so that moving to its version 2 (#9) barely touches them.

## No sessions

The server never sends anything on its own and keeps nothing between requests, so a session has no use here. Without one:

- No request can receive another's answer, even between two chats of the same app.
- A restart leaves no lost session behind.
- A refreshed token doesn't clash with a session that was tied to the old one.

Issue #6 asks for a session per connection; this reaches the same goal with less code. It was tried with the current SDK: two
clients made 20 rounds of simultaneous calls and each got only its own answers. Building the server object takes about 7 ms
per request. `GET` and `DELETE` on `/mcp` answer `405`, which the protocol allows. Version 2 of the SDK also works per
request by default.

## Disconnecting one app

```sh
docker compose exec arr-mcp node dist/connections.js list
docker compose exec arr-mcp node dist/connections.js disconnect <id>
docker compose exec arr-mcp node dist/connections.js disconnect --all
```

- The command talks to the running server through a socket file inside the container. Nothing new is reachable from the
  network, and only one process writes the file.
- It works from the next request on. A call that is already running finishes.
- Apps choose their own names, so the list also shows the return address, and removes control characters.
- Apps can also give up their own token, through the standard `/revoke` address.

## Updating a server with connected apps

`/mcp` no longer accepts `MCP_AUTH_TOKEN`, without a transition period: that would keep the shared token working for longer.

- Every app signs in once more. If an app doesn't ask for it, remove the connector and add it again.
- Scripts that send `MCP_AUTH_TOKEN` directly stop working.
- The upgrade notes say, in this order: add the volume, replace `MCP_AUTH_TOKEN` (the apps connected before still hold it),
  update, sign in again.

## Restarts

- Connected apps stay signed in, also when the container is replaced, as long as the volume is there. Without a volume they
  sign in again after each replacement.
- A sign-in that is halfway during a restart has to be started again.

## Tests

- **Unit**
  - expiry, refresh, a lost refresh answer, two refreshes at once, reuse of an old refresh token
  - another app's refresh token, disconnecting one of two apps, a replaced `MCP_AUTH_TOKEN`
  - a damaged file, a failed write, a second server started on the same file
  - no answer or stored file contains `MCP_AUTH_TOKEN`, and the file contains no usable token
- **End to end:** two apps working at once, disconnecting one, replacing the container with the same volume. The suite runs
  in parallel again.
- **By hand, before the release:** connect Claude, restart, let it refresh after 24 hours, disconnect it. Only this shows how
  a real app behaves.

## Rollback

Go back to the previous image. It ignores the file, and every app signs in again. This also brings back the shared token.
The volume can stay: after a later update, connections in it that haven't expired work again if `MCP_AUTH_TOKEN` is the same.

## Main alternative

Signed tokens that the server doesn't store. They survive a restart without a file, but disconnecting one app or noticing a
stolen refresh token needs a stored list anyway. That means the same volume, plus signing keys.

## Left out

- different rights per app (such as read-only), and several users
- a web page for managing connections
- an external sign-in service, or more than one server process
- Version 2 of the MCP SDK (#9). It follows directly after this: version 1 is only promised updates for
  [at least six months after 27 July 2026](https://github.com/modelcontextprotocol/typescript-sdk#readme). Version 2 has
  `mcpAuthRouter` only in a frozen, deprecated package, so #9 decides between that copy and a small version of our own.

## Pull requests

| # | Change | Risk |
|---|---|---|
| 1 | This design | low |
| 2 | `/mcp` without sessions, end-to-end suite in parallel | high |
| 3 | The connection store and its tests, not used yet | medium |
| 4 | Sign-in gives out app tokens, refresh, volume, upgrade notes | high |
| 5 | List and disconnect command, `/revoke` | high |

The release with this change comes after number 5, so that nobody has to sign in twice.
