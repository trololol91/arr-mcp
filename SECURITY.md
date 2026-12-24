# Security

Please report a vulnerability privately: on this repository's **Security** tab, choose **Report a vulnerability**. Don't
open a public issue for it. Only the newest release gets fixes.

What to know when you run this server:

- `MCP_AUTH_TOKEN` gives full control of the connected apps, including deleting files. Use a long random value
  (`openssl rand -hex 32`) and replace it if it may have leaked. Every connected app then has to sign in again.
- The limit on failed logins covers only the login form, so it doesn't make a short or guessable token safe.
- Put the server behind HTTPS. Don't publish Sonarr, Radarr, Seerr or qBittorrent themselves.
