#!/bin/sh
# End-to-end suite: the real image against stand-ins for Sonarr, Radarr, Seerr, qBittorrent, TMDB and
# AniList, driven by an MCP client and a browser (Playwright). CI and local runs are the same; the
# machine needs Docker. The containers have no network, so nothing outside can be reached.
#
# scripts/e2e.sh --no-docker is for a machine without Docker, such as a coding agent's sandbox: the
# same tests against the built code (dist/) as plain processes. It doesn't test the image, so it
# doesn't replace the run in CI. It needs `npm ci`, the free ports 3000 (open to the local network
# while it runs) and 4000, and Playwright's Chromium (`npx playwright install chromium-headless-shell`);
# E2E_BROWSER=<path> uses another Chromium.
set -eu
cd "$(dirname "$0")/.."

case "${1:-}" in
    '') ;;
    --no-docker) exec scripts/e2e-no-docker.sh ;;
    *) echo "usage: scripts/e2e.sh [--no-docker]" >&2; exit 2 ;;
esac

IMAGE_VERSION=$(sed -n 's/^FROM mcr\.microsoft\.com\/playwright:v\([0-9.]*\)-.*/\1/p' e2e/Dockerfile)
PACKAGE_VERSION=$(sed -n 's/^ *"@playwright\/test": *"\([^"]*\)".*/\1/p' package.json)
if [ -z "$IMAGE_VERSION" ] || [ "$IMAGE_VERSION" != "$PACKAGE_VERSION" ]; then
    echo "e2e: the Playwright image (v$IMAGE_VERSION) and @playwright/test ($PACKAGE_VERSION) differ" >&2
    exit 1
fi

# Names unique to this run, so two runs on one machine don't collide.
RUN="arr-mcp-e2e-$$-$(od -An -N4 -tx4 /dev/urandom | tr -d ' ')"
TOKEN=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')

cleanup() {
    docker rm -f -v "$RUN-runner" "$RUN-app" "$RUN-fakes" >/dev/null 2>&1 || true
    docker volume rm -f "$RUN-data" "$RUN-state" >/dev/null 2>&1 || true
    docker rmi "$RUN-app" "$RUN-runner" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

rm -rf test-results

echo "== images"
docker build -q -t "$RUN-app" .
docker build -q -t "$RUN-runner" -f e2e/Dockerfile .

echo "== stand-ins and app"
docker run -d --name "$RUN-fakes" --network none "$RUN-runner" node e2e/fakes.ts >/dev/null
fake=http://127.0.0.1:4000
start_app() {
    docker run -d --name "$RUN-app" --network "container:$RUN-fakes" \
        -v "$RUN-data:/data" \
        -e "MCP_AUTH_TOKEN=$TOKEN" -e ISSUER_URL=http://127.0.0.1:3000 \
        -e "SONARR_URL=$fake/sonarr" -e SONARR_API_KEY=sonarr-key \
        -e "RADARR_URL=$fake/radarr" -e RADARR_API_KEY=radarr-key \
        -e "SEERR_URL=$fake/seerr" -e SEERR_API_KEY=seerr-key \
        -e "QBT_URL=$fake/qbt" \
        -e "TMDB_URL=$fake/tmdb" -e TMDB_API_KEY=tmdb-key \
        -e "ANILIST_URL=$fake/anilist" \
        "$RUN-app" >/dev/null
}
start_app

# Traces and screenshots of failed tests; CI uploads this folder.
run_tests() {
    status=0
    docker run --name "$RUN-runner" --network "container:$RUN-fakes" --init --shm-size=1g \
        -v "$RUN-state:/state" -e E2E_STATE=/state -e "CI=${CI:-}" -e "MCP_AUTH_TOKEN=$TOKEN" \
        "$RUN-runner" npx playwright test -c e2e/playwright.config.ts --project="$1" || status=$?
    docker cp "$RUN-runner:/work/test-results" . >/dev/null 2>&1 || true
    docker rm -f -v "$RUN-runner" >/dev/null
    rm -f test-results/.last-run.json
    if [ "$status" -ne 0 ]; then
        echo "e2e: failed (exit $status); see test-results/. The app's log:" >&2
        docker logs --tail 40 "$RUN-app" >&2 || true
        exit "$status"
    fi
}

echo "== suite"
run_tests suite

echo "== disconnect one app with the command"
# The last one: a test that CI repeats connects it again.
ID=$(docker exec "$RUN-app" node dist/connections.js list | awk '/ "leaves"$/{id=$1} END{print id}')
docker exec "$RUN-app" node dist/connections.js disconnect "${ID:?the app is not in the list}"

echo "== a new container with the same volume"
docker rm -f -v "$RUN-app" >/dev/null
start_app
run_tests replaced
