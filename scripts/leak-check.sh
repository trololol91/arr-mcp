#!/bin/sh
# Refuses private IPv4 addresses and tailnet names in the repo's files: this repo holds placeholders only, real
# values belong to the deployment. Checks tracked and new (not ignored) files.
set -eu
cd "$(dirname "$0")/.."
if git ls-files -z -co --exclude-standard -- . ':!package-lock.json' \
    | xargs -0 grep -nIE '\b(10\.[0-9]+\.[0-9]+\.[0-9]+|192\.168\.[0-9]+\.[0-9]+|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]+\.[0-9]+)\b|\.ts\.net\b'; then
    echo "leak-check: private addresses or tailnet names found (above); use placeholders" >&2
    exit 1
fi
echo "leak-check: ok"
