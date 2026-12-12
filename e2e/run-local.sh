#!/usr/bin/env bash
# Runs the five demo story tests against a local build from run.sh.
#
# No Clothsy key is needed: the product talks to e2e/fake-clothsy.mjs through
# CLOTHSY_BASE_URL, which returns the uploaded garment photo as the try-on result.
# The photo check, the photo pick and the result check call OpenAI for real, so
# OPENAI_API_KEY must be in repo/.env. The owner token from repo/.env lifts the
# visitor cap so all 12 products can run, as in the demo story.
#
# The fake makes three products take the paths the story needs:
#   sunday-dot attempt 1   the try-on fails (credit returned, Try again)       step 3
#   city-trench attempt 1  the result is the person photo unchanged -> Fix image  steps 4, 5
#   harbour-tee attempt 1  unchanged, and its only usable photo -> Leave off    steps 4, 5
#
# Usage: e2e/run-local.sh            build, start, test, stop
#        KEEP=1 e2e/run-local.sh     leave both servers running after the tests
# Logs: /tmp/preflight-e2e-run.log (run.sh), /tmp/preflight-e2e-fake.log (fake Clothsy),
#       /tmp/e2e-run.log (Playwright). Results: e2e/results.json.
set -euo pipefail
cd "$(dirname "$0")/.."

free_port() { python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])"; }
P=${PORT:-$(free_port)}
F=$(free_port)
DATA=$(mktemp -d /tmp/preflight-e2e-XXXXXX)
mkdir -p "$DATA/seed"

if [ -z "${OWNER_TOKEN:-}" ] && [ -f .env ]; then
  OWNER_TOKEN=$(grep -E '^OWNER_TOKEN=' .env | tail -1 | cut -d= -f2- | tr -d '"' || true)
fi
[ -n "${OWNER_TOKEN:-}" ] || { echo "run-local: OWNER_TOKEN is not set and not in .env" >&2; exit 1; }

FAKE_CLOTHSY_PORT=$F \
FAKE_CLOTHSY_FAIL=${FAKE_CLOTHSY_FAIL-sunday-dot-1} \
FAKE_CLOTHSY_UNCHANGED=${FAKE_CLOTHSY_UNCHANGED-city-trench-1,harbour-tee-1} \
FAKE_CLOTHSY_TRYON_MS=${FAKE_CLOTHSY_TRYON_MS:-10000} \
  node e2e/fake-clothsy.mjs > /tmp/preflight-e2e-fake.log 2>&1 &
FAKE_PID=$!

stop() {
  pkill -f "next start -p $P" 2>/dev/null || true
  # The next-server child renames its process, so also stop whatever still listens on the port.
  for pid in $(ss -ltnpH "sport = :$P" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    kill "$pid" 2>/dev/null || true
  done
  kill "$FAKE_PID" 2>/dev/null || true
}
[ -n "${KEEP:-}" ] || trap stop EXIT

# Each run gets an empty data and seed folder, so earlier runs and the committed seed do not matter.
(PORT=$P OWNER_TOKEN=$OWNER_TOKEN CLOTHSY_API_KEY=fake_local_e2e CLOTHSY_BASE_URL=http://127.0.0.1:$F/api/v1 \
  DATA_DIR=$DATA SEED_DIR=$DATA/seed PUBLIC_BASE_URL=http://127.0.0.1:$P \
  ./run.sh > /tmp/preflight-e2e-run.log 2>&1 &)

for _ in $(seq 100); do
  curl -fsS "http://127.0.0.1:$P/api/health" > /dev/null 2>&1 && break
  sleep 3
done
curl -fsS "http://127.0.0.1:$P/api/health" > /dev/null || { echo "run-local: server did not start"; tail -20 /tmp/preflight-e2e-run.log; exit 1; }
echo "run-local: product on http://127.0.0.1:$P, fake Clothsy on $F, data in $DATA"

cd e2e
[ -d node_modules ] || npm install --no-audit --no-fund > /tmp/e2e-install.log 2>&1
npx playwright install chromium > /tmp/e2e-install.log 2>&1
set +e
BASE_URL=http://127.0.0.1:$P OWNER_TOKEN=$OWNER_TOKEN npx playwright test > /tmp/e2e-run.log 2>&1
code=$?
set -e
tail -30 /tmp/e2e-run.log
exit $code
