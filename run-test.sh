#!/usr/bin/env bash
# Run legacy regression tests on a DEDICATED backend, never on 4780/4781.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEST_PORT="${PI_MOBILE_TEST_PORT:-4790}"
TOKEN_FILE="$HOME/.pi-mobile/token"

# Never stop an unrelated process, even on an isolated port.
if [[ ! "$TEST_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || (( TEST_PORT > 65535 || TEST_PORT == 4780 || TEST_PORT == 4781 )); then
  echo "Invalid isolated test port: $TEST_PORT" >&2
  exit 2
fi
if ss -tln | grep -qE ":${TEST_PORT} "; then
  echo "Test port already occupied: $TEST_PORT" >&2
  exit 2
fi
echo "[run-test] starting fresh test server on ${TEST_PORT} ..."
PI_MOBILE_WEB=legacy PI_MOBILE_PORT="${TEST_PORT}" SRVLOG=1 nohup bash "$DIR/run.sh" > /tmp/pimobile-test.log 2>&1 &
TEST_SERVER_PID=$!
# 退出时一定要收掉测试服务: 它会拉起 pi 子进程, 子进程继承 fd 会让
# `bash run-test.sh | grep ...` 这类管道永远等不到 EOF(看起来"跑完不返回")
cleanup() {
  kill "$TEST_SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT
for i in $(seq 1 30); do
  sleep 1
  if curl -s -m 2 -o /dev/null "http://127.0.0.1:${TEST_PORT}/api/state?token=$(cat "$TOKEN_FILE")"; then
    echo "[run-test] test server up after ${i}s"
    break
  fi
done

# 2. Run the suites (tests read PI_MOBILE_TEST_PORT themselves)
cd "$DIR"
node test/theme-smoke-test.mjs
TM=$?
node test/process-box-test.mjs
PB=$?
node test/theme-interaction-test.mjs
TI=$?
node test/queue-dock-test.mjs
QD=$?
node test/tool-card-test.mjs
TC=$?
node test/scroll-anchor-test.mjs
SA=$?
node test/bang-card-test.mjs
BG=$?
node test/session-card-test.mjs
SC=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/terminal-stream-test.mjs
TS=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/ws-test.mjs
WS=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/logic-test.mjs
LG=$?

echo "=============================================="
echo "theme-smoke:  $([ $TM -eq 0 ] && echo PASS || echo "FAIL (exit $TM)")"
echo "process-box: $([ $PB -eq 0 ] && echo PASS || echo "FAIL (exit $PB)")"
echo "theme-ui:   $([ $TI -eq 0 ] && echo PASS || echo "FAIL (exit $TI)")"
echo "queue-dock: $([ $QD -eq 0 ] && echo PASS || echo "FAIL (exit $QD)")"
echo "tool-card:  $([ $TC -eq 0 ] && echo PASS || echo "FAIL (exit $TC)")"
echo "scroll:     $([ $SA -eq 0 ] && echo PASS || echo "FAIL (exit $SA)")"
echo "bang-card:  $([ $BG -eq 0 ] && echo PASS || echo "FAIL (exit $BG)")"
echo "sess-card:  $([ $SC -eq 0 ] && echo PASS || echo "FAIL (exit $SC)")"
echo "terminal:   $([ $TS -eq 0 ] && echo PASS || echo "FAIL (exit $TS)")"
echo "ws-test:    $([ $WS -eq 0 ] && echo PASS || echo "FAIL (exit $WS)")"
echo "logic-test: $([ $LG -eq 0 ] && echo PASS || echo "FAIL (exit $LG)")"
echo "=============================================="
[ $TM -eq 0 ] && [ $PB -eq 0 ] && [ $TI -eq 0 ] && [ $QD -eq 0 ] && [ $TC -eq 0 ] && [ $SA -eq 0 ] && [ $BG -eq 0 ] && [ $SC -eq 0 ] && [ $TS -eq 0 ] && [ $WS -eq 0 ] && [ $LG -eq 0 ]
