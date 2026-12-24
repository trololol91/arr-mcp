#!/bin/sh
# Refuses private IPv4 addresses and tailnet names in the repo's files: this repo holds placeholders only, real
# values belong to the deployment. Checks tracked and new (not ignored) files, binary ones too. Anything but a clean
# search fails.
set -eu
cd "$(dirname "$0")/.."
n='[0-9]+'
private="10\.$n\.$n\.$n|192\.168\.$n\.$n|172\.(1[6-9]|2[0-9]|3[01])\.$n\.$n|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.$n\.$n"

search() {   # search [<git grep option>]: fails on a match, and when the search itself fails
    found=0
    git grep "$@" -naE "\b($private)\b|\.ts\.net\b" -- . ':!package-lock.json' ':!uv.lock' || found=$?
    case "$found" in
        1) ;;
        0) echo "leak-check: private addresses or tailnet names found (above); use placeholders" >&2; exit 1 ;;
        *) echo "leak-check: the search itself failed (git grep: $found)" >&2; exit 1 ;;
    esac
}
search               # tracked files, also those that .gitignore names
search --untracked   # and new files, without ignored ones
echo "leak-check: ok"
