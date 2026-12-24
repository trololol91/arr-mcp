#!/bin/sh
# The project's checks: CI runs this on every pull request; the pre-commit hook runs the same checks.
set -eu
cd "$(dirname "$0")/.."
echo "== install (lockfile, no install scripts)"
npm ci --ignore-scripts --no-audit --no-fund
echo "== typecheck"
npm run typecheck
echo "== lint"
npm run lint
echo "== tests with coverage (80% minimum)"
npm run test:coverage
echo "== build"
npm run build
echo "== leak check"
./scripts/leak-check.sh
