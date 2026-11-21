#!/usr/bin/env bash
# Run the full test suite against a DEDICATED test server on port 4781.
# The user's production server on 4780 is never touched.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEST_PORT="${PI_MOBILE_TEST_PORT:-4781}"
TOKEN_FILE="$HOME/.pi-mobile/token"

# 1. Make sure a test server is running on the test port
if curl -s -m 2 -o /dev/null "http://127.0.0.1:${TEST_PORT}/api/state?token=$(cat "$TOKEN_FILE")"; then
  echo "[run-test] test server already up on ${TEST_PORT}"
else
  echo "[run-test] starting test server on ${TEST_PORT} ..."
  PI_MOBILE_PORT="${TEST_PORT}" nohup bash "$DIR/run.sh" > /tmp/pimobile-test.log 2>&1 &
  for i in $(seq 1 30); do
    sleep 1
    if curl -s -m 2 -o /dev/null "http://127.0.0.1:${TEST_PORT}/api/state?token=$(cat "$TOKEN_FILE")"; then
      echo "[run-test] test server up after ${i}s"
      break
    fi
  done
fi

# 2. Run the suites (tests read PI_MOBILE_TEST_PORT themselves)
cd "$DIR"
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/ws-test.mjs
WS=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/logic-test.mjs
LG=$?

echo "=============================================="
echo "ws-test:    $([ $WS -eq 0 ] && echo PASS || echo "FAIL (exit $WS)")"
echo "logic-test: $([ $LG -eq 0 ] && echo PASS || echo "FAIL (exit $LG)")"
echo "=============================================="
[ $WS -eq 0 ] && [ $LG -eq 0 ]
