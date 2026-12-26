#!/bin/sh
# Runs a test plan (test-plan/<area>/plan.md) on this computer: builds the app, runs the unit tests,
# starts the app with empty data, a random token and stand-ins for all services, runs the test cases,
# and stops what it started.
#
# usage: test-plan/run.sh tools|pages
#
# It needs `npm ci` and the free ports 3000, 4000 and 4001, and for the pages Playwright's Chromium
# (`npx playwright install chromium-headless-shell`, or E2E_BROWSER=<path> for another one). The app
# listens on all network interfaces while it runs, like in `scripts/e2e.sh --no-docker`. The results
# are in test-results/<area>/.
set -eu
cd "$(dirname "$0")/.."

AREA=${1:-}
case "$AREA" in
    tools|pages) ;;
    *) echo "usage: test-plan/run.sh tools|pages" >&2; exit 2 ;;
esac

# Something else on these ports would be tested instead of the app.
node -e '
    for (const port of [3000, 4000, 4001]) {
        require("node:net").createServer()
            .once("error", (e) => {
                console.error(`test-plan: port ${port} is not free (${e.code})`);
                process.exit(1);
            })
            .listen(port, function () { this.close(); });
    }'

# The settings of the end-to-end tests. The services are the stand-in of this run on port 4001, which
# passes on what it has no answer for to the one of the end-to-end tests on port 4000.
SETTINGS=$(grep -v '^#' e2e/app-settings | sed 's|^\([A-Z]*_URL\)=http://127\.0\.0\.1:4000/|\1=http://127.0.0.1:4001/|')
for setting in $SETTINGS; do
    case "$setting" in
        *_URL=http://127.0.0.1:4000*)
            echo "test-plan: $setting goes past the stand-in of this run" >&2; exit 1 ;;
        *_URL=http://127.0.0.1:[0-9]*) ;;
        *_URL=*) echo "test-plan: $setting is not an address of this computer" >&2; exit 1 ;;
    esac
done
for name in ISSUER SONARR RADARR SEERR QBT TMDB ANILIST; do
    case "$SETTINGS" in
        *"${name}_URL="*) ;;
        *) echo "test-plan: ${name}_URL is not set, so the app could reach the real service" >&2; exit 1 ;;
    esac
done

TMP=$(mktemp -d)
TOKEN=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
OUT=test-results/$AREA
APP=
FAKES=
NODE=$(node -p process.execPath)

stop() {   # stop <pid>
    [ -n "$1" ] || return 0
    kill "$1" 2>/dev/null || true
    wait "$1" 2>/dev/null || true
}
cleanup() {
    stop "$APP"
    stop "$FAKES"
    rm -rf "$TMP"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

rm -rf "$OUT"
mkdir -p "$OUT"
mkdir -m 700 "$TMP/data"

echo "== build"
npm run build >"$TMP/build.log" 2>&1 || { cat "$TMP/build.log" >&2; exit 1; }

echo "== unit tests"
# A failed one is a result: cases.ts reports the test cases that name it.
npx vitest run --reporter=json --outputFile="$OUT/unit-tests.json" >"$TMP/unit.log" 2>&1 || true
[ -s "$OUT/unit-tests.json" ] || { cat "$TMP/unit.log" >&2; exit 1; }

echo "== stand-ins and app"
"$NODE" e2e/fakes.ts >"$TMP/fakes.log" 2>&1 &
FAKES=$!
# A clean environment, so settings of this computer never reach the app. Its time zone is behind UTC,
# because that is where a date can move to the day before.
# shellcheck disable=SC2086 # one word per setting
env -i "PATH=$PATH" "HOME=$TMP" "TMPDIR=$TMP" "DATA_DIR=$TMP/data" TZ=America/New_York \
    "MCP_AUTH_TOKEN=$TOKEN" $SETTINGS "$NODE" dist/index.js >"$TMP/app.log" 2>&1 &
APP=$!

echo "== test cases"
status=0
MCP_AUTH_TOKEN="$TOKEN" E2E_STATE="$TMP" "$NODE" "test-plan/$AREA/cases.ts" "$OUT" || status=$?
# Without results it was not a test case that failed, but the run itself.
[ -s "$OUT/results.md" ] || tail -n 20 "$TMP/fakes.log" "$TMP/app.log" >&2
exit "$status"
