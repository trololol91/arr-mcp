# Security

Please report a vulnerability privately: on this repository's **Security** tab, choose **Report a vulnerability**. Don't
open a public issue for it. Only the newest release gets fixes.

What to know when you run this server:

- `MCP_AUTH_TOKEN` gives full control of the connected apps, including deleting files. Use a long random value
  (`openssl rand -hex 32`) and replace it if it may have leaked. Every connected app then has to sign in again.
- An app never sees `MCP_AUTH_TOKEN`. After the sign-in it gets tokens of its own: one for access that ends after 24 hours,
  and one to refresh it that ends after 90 days without use. Each of them gives the same full control while it is valid.
- If one app or its device is lost, disconnect that app: README.md, "Connected apps". If `MCP_AUTH_TOKEN` itself may have
  leaked, replace it instead.
- If an old refresh token is used again, the server takes it for stolen, disconnects that app and logs it.
- The connected apps are kept in `connections.json` in `DATA_DIR`. It holds hashes, no usable tokens. Restoring an old copy
  can bring back an app that was disconnected since.
- The limit on failed logins covers only the login form, so it doesn't make a short or guessable token safe.
- Put the server behind HTTPS. Don't publish Sonarr, Radarr, Seerr or qBittorrent themselves.
