#!/usr/bin/env bash
# Unit and route tests. CI and every builder run this; e2e/ needs a running product and is not part of it.
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci --silent
npx tsc --noEmit
npx vitest run --reporter=dot
