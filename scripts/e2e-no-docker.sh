#!/bin/sh
# The end-to-end tests without Docker; scripts/e2e.sh --no-docker says when to use it and what it
# needs. The app gets a clean environment, so settings of this machine never reach it.
set -eu
cd "$(dirname "$0")/.."

# Something else on these ports would be tested instead of the app.
node -e '
    for (const port of [3000, 4000]) {
        require("node:net").createServer()
            .once("error", (e) => {
                console.error(`e2e: port ${port} is not free (${e.code})`);
                process.exit(1);
            })
            .listen(port, function () { this.close(); });
    }'

TMP=$(mktemp -d)
TOKEN=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
APP=
FAKES=
TESTS=
# Its own path: a version manager's "node" may need the HOME that the app does not get.
NODE=$(node -p process.execPath)

stop() {   # stop <pid> [<signal>]
    [ -n "$1" ] || return 0
    kill -s "${2:-TERM}" "$1" 2>/dev/null || true
    wait "$1" 2>/dev/null || true
}
cleanup() {
    stop "$TESTS" INT   # on another signal Playwright leaves its browsers running
    stop "$APP"
    stop "$FAKES"
    rm -rf "$TMP"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

rm -rf test-results
mkdir -m 700 "$TMP/data" "$TMP/state"

echo "== build"
npm run build >"$TMP/build.log" 2>&1 || { cat "$TMP/build.log" >&2; exit 1; }

# Runs a file of the app with only the settings it needs. TMPDIR holds the socket of the command.
app() {
    # shellcheck disable=SC2046 # one word per setting
    exec env -i "PATH=$PATH" "HOME=$TMP" "TMPDIR=$TMP" "DATA_DIR=$TMP/data" \
        "MCP_AUTH_TOKEN=$TOKEN" $(grep -v '^#' e2e/app-settings) "$NODE" "$@"
}
start_app() {
    app dist/index.js >>"$TMP/app.log" 2>&1 &
    APP=$!
}

echo "== stand-ins and app"
node e2e/fakes.ts >"$TMP/fakes.log" 2>&1 &
FAKES=$!
start_app

# Two browsers at a time: a sandbox often limits the number of processes.
run_tests() {
    status=0
    # In the background: the shell acts on a signal only when no command runs in the foreground.
    MCP_AUTH_TOKEN="$TOKEN" E2E_STATE="$TMP/state" "$NODE" node_modules/@playwright/test/cli.js \
        test -c e2e/playwright.config.ts --project="$1" --workers=2 &
    TESTS=$!
    wait "$TESTS" || status=$?
    TESTS=
    rm -f test-results/.last-run.json
    if [ "$status" -ne 0 ]; then
        echo "e2e: failed (exit $status); see test-results/. The logs of the stand-ins and the app:" >&2
        tail -n 40 "$TMP/fakes.log" "$TMP/app.log" >&2
        exit "$status"
    fi
}

echo "== suite"
run_tests suite

echo "== disconnect one app with the command"
ID=$( (app dist/connections.js list) | awk '/ "leaves"$/{id=$1} END{print id}')
(app dist/connections.js disconnect "${ID:?the app is not in the list}")

echo "== a new process with the same data"
stop "$APP"
start_app
run_tests replaced

echo "e2e: passed without Docker; the image itself was not tested"
