#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm ci
npm run build
exec npx next start -p "${PORT:?PORT must be set}" -H "${HOST:-127.0.0.1}"
