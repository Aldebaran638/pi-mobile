#!/usr/bin/env bash
# Run the full test suite against a DEDICATED test server on port 4781.
# The user's production server on 4780 is never touched.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEST_PORT="${PI_MOBILE_TEST_PORT:-4781}"
TOKEN_FILE="$HOME/.pi-mobile/token"

# 1. Always start a FRESH test server: a reused server carries leftover open
# sessions from crashed/finished runs, and that stale state causes flaky
# re-entry/bang assertions. Kill whatever is on the test port first.
for pid in $(ss -tlnp 2>/dev/null | grep ":${TEST_PORT} " | grep -o "pid=[0-9]*" | cut -d= -f2 | sort -u); do
  kill "$pid" 2>/dev/null || true
done
sleep 1
echo "[run-test] starting fresh test server on ${TEST_PORT} ..."
PI_MOBILE_PORT="${TEST_PORT}" SRVLOG=1 nohup bash "$DIR/run.sh" > /tmp/pimobile-test.log 2>&1 &
for i in $(seq 1 30); do
  sleep 1
  if curl -s -m 2 -o /dev/null "http://127.0.0.1:${TEST_PORT}/api/state?token=$(cat "$TOKEN_FILE")"; then
    echo "[run-test] test server up after ${i}s"
    break
  fi
done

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
