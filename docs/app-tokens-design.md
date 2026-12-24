# Design: each connected app gets its own token

For issue #6. This page describes the plan. When it is done, `ARCHITECTURE.md` describes the result.

**Done so far:** numbers 1 to 4 of the [pull requests](#pull-requests). The command to list and disconnect apps,
and `/revoke`, are still to come.

## Summary

- **Sign-in** still asks for `MCP_AUTH_TOKEN`, but the app gets its own random access token and refresh token.
- **Storage:** the server keeps only hashes of these tokens, in one small file on a volume.
- **Sessions:** `/mcp` stops using them. Each request is answered on its own, so answers can't get mixed up.
- **Disconnecting:** a command in the container lists the connected apps and disconnects one.

## How it worked before

In version 0.1.1 and earlier:

1. The app registered at `/register`. Anyone can do this, and it proves nothing.
2. `/authorize` showed the login page, where the user entered `MCP_AUTH_TOKEN`.
3. The app exchanged a one-time code (with PKCE) for a token, which was `MCP_AUTH_TOKEN` itself. It never expired, and
   refresh requests were refused.
4. The session ID was derived from the token, so all apps shared one session. Two requests with the same number at the
   same moment could receive each other's answers.
5. Registrations, logins and codes were only in memory. Apps survived a restart only because the token never changed.

## Tokens

| | Access token | Refresh token |
|---|---|---|
| Value | 32 random bytes | 32 random bytes |
| Valid for | 24 hours | 90 days, starting again at each refresh |
| Used for | `/mcp` | `/token`, only by the app it was given to |

**Connection.** Each finished sign-in creates one, with its own ID, app name, return address, dates and tokens. An app that
reaches the server through one backend from several devices shows as one connection.

**Signing in again.** A new sign-in with the same `client_id` replaces the earlier connection of that app, and its old tokens
stop working. A connector that was removed and added again usually registers as a new app, so its old connection stays until
it is disconnected or expires. The list shows the sign-in and last-used dates to tell them apart.

**After a connection ends** (disconnected, expired or removed as stolen), the app's registration is kept for 90 days, for at
most 100 such apps, oldest dropped first. The app then gets `invalid_grant` and can sign in again with the same `client_id`.
Once the registration is gone too, the connector has to be removed and added again.

**Lifetimes.** Every request checks the stored list, so disconnecting works at once whatever the lifetime. A shorter one
would mainly add refreshes, and [some users report](https://github.com/anthropics/claude-ai-mcp/issues/228) that these
don't always happen. An app that isn't used for 90 days signs in again.

**Refresh.** Each refresh gives a new pair, as
[Claude's connector docs](https://claude.com/docs/connectors/building/authentication) ask of servers like this one.

- The old refresh token works until 60 seconds after the new pair is first used. A lost answer, or two refreshes at the
  same moment, therefore don't sign the app out.
- Repeating a refresh in that time gives the same new pair again, never a second one, so a connection has one chain of
  tokens. For this the server keeps the new pair in memory, not in the file. After a restart it can't repeat the pair: if
  the pair was never used, a new one replaces it; if it was used, the answer is `invalid_grant` and the connection stays.
- The first use of a new pair, by either of its tokens, is saved at once with its time, before the request is answered. So
  these rules also hold right after a restart.
- If the old refresh token is used after the 60 seconds, it counts as stolen: the connection is removed and the answer is
  `invalid_grant`. Hashes of old refresh tokens are kept until those tokens would have expired, so this is noticed for the
  full 90 days.
- A connection has at most 1,000 pairs, so that an app that keeps refreshing can't fill the disk. The next refresh ends the
  connection, with `invalid_grant` and a line in the log. Old pairs aren't dropped instead: a thief could then refresh until
  the stolen token is forgotten. Normal use needs about 90 pairs.
- The previous access token works until its own expiry, unless the connection ends.

**Expired or unknown tokens** always get `401`, with the `WWW-Authenticate` header that points to the sign-in details. An app
needs this answer to know that it must refresh or sign in.

**App secrets.** Every app is registered as a public client (`token_endpoint_auth_method: none`), whatever it asked for, so
there are no app secrets to store. PKCE and the changing refresh tokens protect it.

## Storage

- **File:** `connections.json` in `DATA_DIR`, readable only by the server's user. The default is `./data`, which git and
  Docker ignore. The image sets `/data` and creates that folder, and the compose example gets a named volume.
- **Hashes:** HMAC-SHA256 of the token, with `MCP_AUTH_TOKEN` as the key. Replacing `MCP_AUTH_TOKEN` therefore still signs
  every app out, as `SECURITY.md` promises. The old entries stay in the list until they expire or are disconnected.
- **Writing:** to a temporary file, then renamed, and both the file and its folder are flushed to disk. If only the folder
  can't be flushed, that is logged and the change counts as saved. A token is sent only after it is saved. The "last used"
  date in the list is saved at most once an hour; the first use of a new pair is saved at once (see above).
- **One server per file:** each server makes a random ID at its start and writes it into the file, so the server that started
  last owns the file. The server looks at the ID before each write and every 10 seconds. If it isn't its own, it writes nothing
  more, answers every request with `503`, also `/health`, and logs what to do: stop the other server, then restart this one.
  - It doesn't exit: Docker would start it again, and the two would keep stopping each other.
  - Each check and write is one uninterrupted step (synchronous file calls), so writes of the same server can't overlap or
    lose a change.
  - An app that was disconnected on the newer server is refused by the older one after 10 seconds at most.
  - If the two write at exactly the same moment, the newer one can be the one that stops. The log then says so.
  - There is no lock file that could stay behind after a crash.
- **Registrations** are saved only once a sign-in is finished, so strangers can't fill the file or push out a connected app.
- **Problems at the start:** if the file is damaged or the folder isn't writable, the server stops with a clear message.
- **Problems while running,** such as a full disk. The server doesn't exit.
  - If a change can't be saved, that request fails, no token is given out, and the change isn't kept in memory. `/mcp`,
    `/token` and `/revoke` then answer with a temporary server error (5xx), never `401` or `invalid_grant`: an app could throw
    away valid tokens because of those.
  - Ending a connection is the exception (the command, `/revoke`, a stolen refresh token, too many pairs): the app is
    blocked at once. The server tries to save it again every 10 seconds until it works, and logs both the failure and the
    later save. The command says that it isn't saved yet. Only a restart before that brings the app back.
  - A stolen refresh token always gets a plain `invalid_grant`. That the save failed is only in the log.
  - If only the "last used" date can't be saved, that is logged and the request goes on.
  - If the file is missing or unreadable, the server answers `503` until it can be read again, and doesn't make a new one.
- **Backups:** restoring an old copy of the file can bring back an app that was disconnected since. Stop the
  server before restoring, and check the list afterwards.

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
  network, and only the server writes the file. The socket is in a folder of its own that
  only the server's user can open, never in `DATA_DIR`, which another server could share. One left over from a crash is
  removed at the start.
- On a server that no longer owns the file, the command fails with a clear error.
- It works from the next request on. A call that is already running finishes.
- Apps choose their own names, so the list also shows the return address, and removes control characters.
- Apps can also give up their own access, through the standard `/revoke` address. Revoking either token ends the whole
  connection. A token of another app is left alone, and the answer doesn't tell that it exists.

## Updating a server with connected apps

`/mcp` no longer accepts `MCP_AUTH_TOKEN`, without a transition period: that would keep the shared token working for longer.

- Every app signs in once more. If an app doesn't ask for it, remove the connector and add it again.
- Scripts that send `MCP_AUTH_TOKEN` directly stop working.
- The upgrade notes say, in this order: add the volume, replace `MCP_AUTH_TOKEN` (the apps connected before still hold it),
  update, sign in again. They also say that a folder mounted from the host must belong to the user of the image (1001).

## Restarts

- Connected apps stay signed in, also when the container is replaced, as long as the volume is there. Without a volume they
  sign in again after each replacement.
- A sign-in that is halfway during a restart has to be started again.

## Tests

- **Unit**
  - expiry, refresh, reuse of an old refresh token
  - a lost refresh answer and two refreshes at once give the same pair, also what happens to them after a restart
  - another app's refresh token, disconnecting one of two apps, a replaced `MCP_AUTH_TOKEN`
  - signing in again with the same `client_id`, both while connected and after a disconnect
  - a damaged file and a folder that isn't writable at the start: the server stops
  - a failed write at a sign-in, a refresh and a first use: a 5xx answer, no token, and nothing changed
  - a failed write at a disconnect and at `/revoke`: the app is blocked, the command reports it, `/revoke` answers 5xx, and it
    is saved within 10 seconds of the disk working again, without any other write
  - a failed write at a stolen refresh token: `invalid_grant`, and the connection is blocked
  - a file that goes missing while running: `503`, and normal answers once it is back
  - the socket: only the server's user can open its folder, it isn't in `DATA_DIR`, and a leftover one is removed
  - the new pair is used, the server restarts straight away, and the old refresh token comes back after 60 seconds: the
    connection is removed
  - a second server started on the same file: the first one answers `503`, changes nothing, and its command fails
  - many refreshes and first uses at once while the file is checked: no `503`, and no change is lost
  - `/revoke` with each kind of token and with another app's token; control characters in an app's name
  - no answer or stored file contains `MCP_AUTH_TOKEN`, and the file contains no usable token
- **End to end:** two apps working at once (kept as a test from number 2 on), disconnecting one, replacing the container with
  the same volume. The suite runs in parallel again.
- **By hand, before the release:** connect Claude, restart, let it refresh after 24 hours, disconnect it. Only this shows how
  a real app behaves.

## Rollback

Go back to the previous image. It ignores the file, and every app signs in again. If an app doesn't ask for it, remove the
connector and add it again. This also brings back the shared token. The volume can stay.

The apps then hold `MCP_AUTH_TOKEN` again, so it has to be replaced again at the next update, as with the first one. The
connections in the file don't come back after that.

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
| 2 | `/mcp` without sessions, test with two apps at once, parallel suite, sessions in `ARCHITECTURE.md` | high |
| 3 | The connection store and its tests, not used yet | medium |
| 4 | Sign-in gives out app tokens, refresh, volume, upgrade notes, and the documentation below | high |
| 5 | List and disconnect command, `/revoke`, and their documentation | high |

Number 4 also adds `data` to `.gitignore` and `.dockerignore`, and updates what is no longer true: `ARCHITECTURE.md` (nothing
on disk, no refresh tokens), `SECURITY.md`, the settings in `README.md` (`DATA_DIR`), and the rule in
`AGENTS.md` about answering with the access token. The new rule: no answer ever contains `MCP_AUTH_TOKEN`, and an app's
tokens go only to that app, after its own sign-in or refresh. The owner approves that wording explicitly.

`AGENTS.md` also names the files that guard the whole server. The connection store joins them in number 4, the command and its
socket in number 5. Number 5 describes the commands in `README.md`, and `SECURITY.md` then says that one app can be disconnected.

The release with this change comes after number 5, so that nobody has to sign in twice.
