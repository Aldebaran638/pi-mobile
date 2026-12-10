#!/usr/bin/env bash
# Run the server-backed regression suites on a DEDICATED backend, never on 4780/4781.
# The UI suites live in frontend/test (vitest); this script covers the wire/PTY paths.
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
# 后端只服务构建产物：先构建再起服务，避免"dist 缺失"被当成环境问题。
echo "[run-test] building frontend ..."
npm --prefix "$DIR/frontend" run build > /tmp/pimobile-build.log 2>&1 || { echo "frontend build failed: /tmp/pimobile-build.log" >&2; exit 2; }
echo "[run-test] starting fresh test server on ${TEST_PORT} ..."
PI_MOBILE_WEB=react PI_MOBILE_PORT="${TEST_PORT}" SRVLOG=1 nohup bash "$DIR/run.sh" > /tmp/pimobile-test.log 2>&1 &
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
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/terminal-stream-test.mjs
TS=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/ws-test.mjs
WS=$?

echo "=============================================="
echo "terminal:   $([ $TS -eq 0 ] && echo PASS || echo "FAIL (exit $TS)")"
echo "ws-test:    $([ $WS -eq 0 ] && echo PASS || echo "FAIL (exit $WS)")"
echo "=============================================="
[ $TS -eq 0 ] && [ $WS -eq 0 ]
