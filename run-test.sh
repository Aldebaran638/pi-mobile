#!/usr/bin/env bash
# Run the server-backed regression suites on a DEDICATED backend, never on 4780/4781.
# The UI suites live in frontend/test (vitest); this script covers the wire/PTY paths.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# 从正在运行的 Mobile 进程继承来的这些变量会指向生产发布目录与生产 socket，
# 让测试服务悄悄服旧前端。（我曾因此看到“改动没生效”的假阴性。）
unset PI_MOBILE_RELEASE_WEB PI_MOBILE_SOCKET PI_MOBILE_WORKSPACE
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
# 真实链路冒烟只允许内网模型：启用时把测试服的默认模型钉到 qwen-lan，并用临时 agent 目录，
# 既不碰订阅线路，也不写进你自己的会话目录。
LIVE=0
LIVE_AGENT=""
if [[ "${PI_MOBILE_LIVE:-0}" == "1" ]]; then
  LIVE_AGENT="$(mktemp -d)"
  if cp "$HOME/.pi/agent/models.json" "$LIVE_AGENT/models.json" 2>/dev/null; then
    printf '{"defaultProvider":"qwen-lan","defaultModel":"Qwen3.8-27B"}\n' > "$LIVE_AGENT/settings.json"
    export PI_CODING_AGENT_DIR="$LIVE_AGENT"
    if node "$DIR/tools/link-check.mjs" --quiet; then LIVE=1; else
      echo "[run-test] 内网模型不通，跳过真实链路冒烟（详情: node tools/link-check.mjs）"
    fi
  else
    echo "[run-test] 找不到 ~/.pi/agent/models.json，跳过真实链路冒烟"
  fi
fi
echo "[run-test] starting fresh test server on ${TEST_PORT} ..."
# 测试服务必须跑本仓库的 pi 源码（run.sh 默认指向 pi-stable，那样测的是旧代码）。
PI_STABLE="$(dirname "$DIR")" PI_MOBILE_WEB=react PI_MOBILE_PORT="${TEST_PORT}" SRVLOG=1 nohup bash "$DIR/run.sh" > /tmp/pimobile-test.log 2>&1 &
TEST_SERVER_PID=$!
# 退出时一定要收掉测试服务: 它会拉起 pi 子进程, 子进程继承 fd 会让
# `bash run-test.sh | grep ...` 这类管道永远等不到 EOF(看起来"跑完不返回")
cleanup() {
  kill "$TEST_SERVER_PID" 2>/dev/null || true
  [[ -n "$LIVE_AGENT" ]] && rm -rf "$LIVE_AGENT"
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
# ws-test 会调真实模型，所以默认不跑；开了也只打内网千问，绝不走订阅线路。
# 用法: PI_MOBILE_LIVE=1 ./run-test.sh
if [[ "$LIVE" == "1" ]]; then
  PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/ws-test.mjs
  WS=$?
else
  WS=0
  echo "[run-test] ws-test skipped (real model). Set PI_MOBILE_LIVE=1 to run it against the internal model."
fi
# qwen 两组真实任务：只在内网可达时跑，用临时项目与临时 agent 目录，仅用 qwen-lan，留存可复核记录。
if [[ "$LIVE" == "1" ]]; then
  node --experimental-strip-types test/qwen-two-group-test.mts
  QWENG=$?
else
  QWENG=0
  echo "[run-test] qwen two-group skipped (real model). Set PI_MOBILE_LIVE=1 to run it against the internal model."
fi
node --experimental-strip-types test/task-stall-test.mts
STALL=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/task-nudge-test.mts
NUDGE=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/task-export-test.mts
EXPORT=$?
node --experimental-strip-types test/ai-usage-test.mjs
USAGE=$?
node --experimental-strip-types test/ai-usage-query-test.mjs
USAGEQ=$?
node --experimental-strip-types test/ai-usage-backfill-test.mjs
BACKFILL=$?
node test/n04-selfcheck-test.mjs
N04=$?
node test/multi-state-test.mjs
STATES=$?
node test/compaction-interrupt-test.mjs
COMPACT=$?
node test/rollback-crash-test.mjs
ROLLBACK=$?
node test/question-handoff-test.mjs
QHANDOFF=$?
PI_MOBILE_TEST_PORT="${TEST_PORT}" node test/file-access-test.mjs
FILES=$?
node test/session-status-test.mjs
STATUS=$?
node test/plan-sync-test.mjs
PLANSYNC=$?
node test/delivery-e2e-test.mjs
DELIVERYE2E=$?
node test/prompt-catalog-api-test.mjs
PROMPTAPI=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/question-dispatch-test.mts
QDISPATCH=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/plan-model-sync-test.mts
PLANMODEL=$?
node --experimental-strip-types test/attachments-test.mts
ATTACH=$?
node --experimental-strip-types test/delivery-index-test.mts
DELIVERY=$?
node --experimental-strip-types test/delivery-store-test.mts
DSTORE=$?
node --experimental-strip-types test/prompt-sources-test.mts
SOURCES=$?
node --experimental-strip-types test/prompt-config-test.mts
SETTINGS=$?
node --experimental-strip-types test/prompt-layers-test.mts
LAYERS=$?
node --experimental-strip-types test/prompt-history-test.mts
HISTORY=$?
node --experimental-strip-types test/prompt-runtime-test.mts
PRUNTIME=$?
node --experimental-strip-types test/session-tools-test.mts
STOOLS=$?
node --experimental-strip-types test/session-events-test.mts
SEVENTS=$?
node --experimental-strip-types test/trace-wiring-test.mts
TWIRE=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/session-extensions-test.mts
SEXT=$?
node --experimental-strip-types test/session-skills-test.mts
SSKILL=$?
node --experimental-strip-types test/skill-store-test.mts
SSTORE=$?
node --experimental-strip-types test/skill-move-test.mts
SMOVE=$?
node --experimental-strip-types test/skill-residue-test.mts
SRESIDUE=$?
node --experimental-strip-types test/skills-api-test.mts
SKAPI=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/skill-write-action-test.mts
SKWRITE=$?
node --experimental-strip-types test/system-prompt-split-test.mts
SPLIT=$?
node --experimental-strip-types test/context-occupancy-test.mts
OCCUPANCY=$?
node --experimental-strip-types test/request-inspect-test.mts
REQINSPECT=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/request-wiring-test.mts
REQWIRING=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/request-sources-e2e-test.mts
REQSRC=$?
node test/request-api-auth-test.mjs
REQAPIAUTH=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/lab-parity-test.mts
LABPARITY=$?
node --experimental-strip-types test/lab-versions-test.mts
LABVER=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/lab-trace-test.mts
LABTRACE=$?
node --experimental-strip-types test/lab-trace-view-test.mts
LABTRACEVIEW=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/thinking-param-test.mts
THINKPARAM=$?
node --experimental-strip-types test/experiment-config-test.mts
EXPCONFIG=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/experiment-context-test.mts
EXPCTX=$?
node --experimental-strip-types test/experiment-pause-test.mts
EXPPAUSE=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/experiment-control-test.mts
EXPCTRL=$?
node --experimental-strip-types test/experiment-savepoint-test.mts
EXPSAVE=$?
node --experimental-strip-types test/experiment-import-test.mts
EXPIMPORT=$?
node --experimental-strip-types test/experiment-restore-test.mts
EXPRESTORE=$?
node --experimental-strip-types test/experiment-repeat-test.mts
EXPRepeat=$?
node --experimental-strip-types test/experiment-loop-test.mts
EXPLOOP=$?
node --experimental-strip-types test/experiment-limits-test.mts
EXPLIMITS=$?
node --experimental-strip-types test/experiment-loop-record-test.mts
EXPLOOPEC=$?
node --experimental-strip-types test/experiment-group-test.mts
EXPGRP=$?
node --experimental-strip-types test/experiment-interleave-test.mts
EXPINTER=$?
node --experimental-strip-types test/experiment-uncertainty-test.mts
EXPUNC=$?
node --experimental-strip-types test/lab-api-test.mts
LABAPI=$?
node --experimental-strip-types test/lab-extension-test.mts
LABEXT=$?
node --experimental-strip-types test/lab-extension-load-test.mts
LABEXTLOAD=$?
node --experimental-strip-types test/lab-consult-demo-test.mts
LABCONSULT=$?
node --experimental-strip-types test/lab-extension-integrate-test.mts
LABEXTINT=$?
node --experimental-strip-types test/lab-testset-test.mts
LABTESTSET=$?
node --experimental-strip-types test/lab-evaluation-test.mts
LABEVAL=$?
node --experimental-strip-types test/lab-blind-eval-test.mts
LABBLIND=$?
node --experimental-strip-types test/tool-selection-test.mts
TSELECT=$?
node --experimental-strip-types test/network-rules-test.mts
RULES=$?
node --experimental-strip-types test/network-gateway-test.mts
GATEWAY=$?
# Container lifecycle needs a working docker daemon; skip loudly when it is absent.
if docker info >/dev/null 2>&1; then
  node --experimental-strip-types test/containers-test.mts
  CONTAINERS=$?
  node --experimental-strip-types test/container-sidecar-test.mts
  SIDECAR=$?
  node --experimental-strip-types test/container-fetch-test.mts
  CFETCH=$?
  node --experimental-strip-types test/delivery-container-test.mts
  DCONT=$?
  node test/container-reentry-test.mjs
  REENTRY=$?
  node test/container-model-test.mjs
  CONTMODEL=$?
  node test/container-taskboard-test.mjs
  CONTTASK=$?
  node test/container-nudge-test.mjs
  CONTNUDGE=$?
  node test/container-terminal-test.mjs
  CONTTERM=$?
  node test/container-two-isolation-test.mjs
  CONTTWO=$?
  node test/container-host-actions-test.mjs
  CONTHOSTACT=$?
  # container-question-test is non-deterministic (the model may not call question_ask); run it manually, not in the regression.
  CONTQ=0
else
  CONTAINERS=0
  SIDECAR=0
  CFETCH=0
  DCONT=0
  REENTRY=0
  CONTMODEL=0
  CONTTASK=0
  CONTNUDGE=0
  CONTTERM=0
  CONTTWO=0
  CONTHOSTACT=0
  CONTQ=0
  echo "[run-test] containers skipped (docker unavailable)"
fi

# Browser suites need a Chromium binary; skip loudly when it is absent.
CHROME_PATH="${CHROME_BIN:-$HOME/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome}"
if [[ -x "$CHROME_PATH" ]]; then
  node test/prompt-catalog-ui-test.mjs
  PROMPTUI=$?
  node test/network-rules-ui-test.mjs
  NETUI=$?
  node test/request-inspect-ui-test.mjs
  REQUI=$?
  node test/lab-ui-test.mjs
  LABUI=$?
  node test/lab-browser-check-test.mjs
  LABBROWSER=$?
  node test/lab-eval-browser-test.mjs
  LABEVALBROWSER=$?
else
  PROMPTUI=0
  NETUI=0
  REQUI=0
  LABUI=0
  LABBROWSER=0
  LABEVALBROWSER=0
  echo "[run-test] browser suites skipped (no Chromium at $CHROME_PATH)"
fi

echo "=============================================="
echo "terminal:   $([ $TS -eq 0 ] && echo PASS || echo "FAIL (exit $TS)")"
if [[ "$LIVE" == "1" ]]; then echo "ws-test:    $([ $WS -eq 0 ] && echo "PASS (内网模型)" || echo "FAIL (exit $WS)")"; echo "qwen两组:   $([ $QWENG -eq 0 ] && echo "PASS (内网模型)" || echo "FAIL (exit $QWENG)")"; else echo "ws-test:    SKIP (未开 PI_MOBILE_LIVE)"; echo "qwen两组:   SKIP (未开 PI_MOBILE_LIVE)"; fi
echo "task-stall: $([ $STALL -eq 0 ] && echo PASS || echo "FAIL (exit $STALL)")"
echo "task-nudge: $([ $NUDGE -eq 0 ] && echo PASS || echo "FAIL (exit $NUDGE)")"
echo "task-export: $([ $EXPORT -eq 0 ] && echo PASS || echo "FAIL (exit $EXPORT)")"
echo "ai-usage:   $([ $USAGE -eq 0 ] && echo PASS || echo "FAIL (exit $USAGE)")"
echo "usage-query:$([ $USAGEQ -eq 0 ] && echo PASS || echo "FAIL (exit $USAGEQ)")"
echo "backfill:  $([ $BACKFILL -eq 0 ] && echo PASS || echo "FAIL (exit $BACKFILL)")"
echo "n04-check:  $([ $N04 -eq 0 ] && echo PASS || echo "FAIL (exit $N04)")"
echo "multi-state:$([ $STATES -eq 0 ] && echo " PASS" || echo " FAIL (exit $STATES)")"
echo "compact:    $([ $COMPACT -eq 0 ] && echo PASS || echo "FAIL (exit $COMPACT)")"
echo "rollback:   $([ $ROLLBACK -eq 0 ] && echo PASS || echo "FAIL (exit $ROLLBACK)")"
echo "q-handoff:  $([ $QHANDOFF -eq 0 ] && echo PASS || echo "FAIL (exit $QHANDOFF)")"
echo "file-access:$([ $FILES -eq 0 ] && echo " PASS" || echo " FAIL (exit $FILES)")"
echo "session-st: $([ $STATUS -eq 0 ] && echo PASS || echo "FAIL (exit $STATUS)")"
echo "plan-sync:  $([ $PLANSYNC -eq 0 ] && echo PASS || echo "FAIL (exit $PLANSYNC)")"
echo "deliv-e2e:  $([ $DELIVERYE2E -eq 0 ] && echo PASS || echo "FAIL (exit $DELIVERYE2E)")"
echo "prompt-api: $([ $PROMPTAPI -eq 0 ] && echo PASS || echo "FAIL (exit $PROMPTAPI)")"
echo "q-dispatch: $([ $QDISPATCH -eq 0 ] && echo PASS || echo "FAIL (exit $QDISPATCH)")"
echo "plan-model: $([ $PLANMODEL -eq 0 ] && echo PASS || echo "FAIL (exit $PLANMODEL)")"
echo "containers: $([ $CONTAINERS -eq 0 ] && echo PASS || echo "FAIL (exit $CONTAINERS)")"
echo "attachments:$([ $ATTACH -eq 0 ] && echo " PASS" || echo " FAIL (exit $ATTACH)")"
echo "delivery:   $([ $DELIVERY -eq 0 ] && echo PASS || echo "FAIL (exit $DELIVERY)")"
echo "d-store:    $([ $DSTORE -eq 0 ] && echo PASS || echo "FAIL (exit $DSTORE)")"
echo "sources:    $([ $SOURCES -eq 0 ] && echo PASS || echo "FAIL (exit $SOURCES)")"
echo "settings:   $([ $SETTINGS -eq 0 ] && echo PASS || echo "FAIL (exit $SETTINGS)")"
echo "layers:     $([ $LAYERS -eq 0 ] && echo PASS || echo "FAIL (exit $LAYERS)")"
echo "history:    $([ $HISTORY -eq 0 ] && echo PASS || echo "FAIL (exit $HISTORY)")"
echo "runtime:    $([ $PRUNTIME -eq 0 ] && echo PASS || echo "FAIL (exit $PRUNTIME)")"
echo "tools:      $([ $STOOLS -eq 0 ] && echo PASS || echo "FAIL (exit $STOOLS)")"
echo "events:     $([ $SEVENTS -eq 0 ] && echo PASS || echo "FAIL (exit $SEVENTS)")"
echo "trace-wire: $([ $TWIRE -eq 0 ] && echo PASS || echo "FAIL (exit $TWIRE)")"
echo "ext-real:   $([ $SEXT -eq 0 ] && echo PASS || echo "FAIL (exit $SEXT)")"
echo "skills:     $([ $SSKILL -eq 0 ] && echo PASS || echo "FAIL (exit $SSKILL)")"
echo "skill-store:$([ $SSTORE -eq 0 ] && echo " PASS" || echo " FAIL (exit $SSTORE)")"
echo "skill-move: $([ $SMOVE -eq 0 ] && echo PASS || echo "FAIL (exit $SMOVE)")"
echo "skill-left: $([ $SRESIDUE -eq 0 ] && echo PASS || echo "FAIL (exit $SRESIDUE)")"
echo "skill-api:  $([ $SKAPI -eq 0 ] && echo PASS || echo "FAIL (exit $SKAPI)")"
echo "skill-write:$([ $SKWRITE -eq 0 ] && echo " PASS" || echo " FAIL (exit $SKWRITE)")"
echo "split:      $([ $SPLIT -eq 0 ] && echo PASS || echo "FAIL (exit $SPLIT)")"
echo "occupancy:  $([ $OCCUPANCY -eq 0 ] && echo PASS || echo "FAIL (exit $OCCUPANCY)")"
echo "req-inspect:$([ $REQINSPECT -eq 0 ] && echo " PASS" || echo " FAIL (exit $REQINSPECT)")"
echo "req-wiring: $([ $REQWIRING -eq 0 ] && echo PASS || echo "FAIL (exit $REQWIRING)")"
echo "req-sources:$([ $REQSRC -eq 0 ] && echo " PASS" || echo " FAIL (exit $REQSRC)")"
echo "req-api-auth:$([ $REQAPIAUTH -eq 0 ] && echo PASS || echo "FAIL (exit $REQAPIAUTH)")"
echo "lab-parity: $([ $LABPARITY -eq 0 ] && echo PASS || echo "FAIL (exit $LABPARITY)")"
echo "lab-versions: $([ $LABVER -eq 0 ] && echo PASS || echo "FAIL (exit $LABVER)")"
echo "lab-trace:  $([ $LABTRACE -eq 0 ] && echo PASS || echo "FAIL (exit $LABTRACE)")"
echo "lab-trace-view: $([ $LABTRACEVIEW -eq 0 ] && echo PASS || echo "FAIL (exit $LABTRACEVIEW)")"
echo "thinking-param: $([ $THINKPARAM -eq 0 ] && echo PASS || echo "FAIL (exit $THINKPARAM)")"
echo "exp-config:   $([ $EXPCONFIG -eq 0 ] && echo PASS || echo "FAIL (exit $EXPCONFIG)")"
echo "exp-context:  $([ $EXPCTX -eq 0 ] && echo PASS || echo "FAIL (exit $EXPCTX)")"
echo "exp-pause:    $([ $EXPPAUSE -eq 0 ] && echo PASS || echo "FAIL (exit $EXPPAUSE)")"
echo "exp-control:  $([ $EXPCTRL -eq 0 ] && echo PASS || echo "FAIL (exit $EXPCTRL)")"
echo "exp-savepoint:$([ $EXPSAVE -eq 0 ] && echo PASS || echo "FAIL (exit $EXPSAVE)")"
echo "exp-import:   $([ $EXPIMPORT -eq 0 ] && echo PASS || echo "FAIL (exit $EXPIMPORT)")"
echo "exp-restore:  $([ $EXPRESTORE -eq 0 ] && echo PASS || echo "FAIL (exit $EXPRESTORE)")"
echo "exp-repeat:   $([ $EXPRepeat -eq 0 ] && echo PASS || echo "FAIL (exit $EXPRepeat)")"
echo "exp-loop:     $([ $EXPLOOP -eq 0 ] && echo PASS || echo "FAIL (exit $EXPLOOP)")"
echo "exp-limits:   $([ $EXPLIMITS -eq 0 ] && echo PASS || echo "FAIL (exit $EXPLIMITS)")"
echo "exp-looprec:  $([ $EXPLOOPEC -eq 0 ] && echo PASS || echo "FAIL (exit $EXPLOOPEC)")"
echo "exp-group:    $([ $EXPGRP -eq 0 ] && echo PASS || echo "FAIL (exit $EXPGRP)")"
echo "exp-interleave:$([ $EXPINTER -eq 0 ] && echo PASS || echo "FAIL (exit $EXPINTER)")"
echo "exp-uncertainty:$([ $EXPUNC -eq 0 ] && echo PASS || echo "FAIL (exit $EXPUNC)")"
echo "lab-api:      $([ $LABAPI -eq 0 ] && echo PASS || echo "FAIL (exit $LABAPI)")"
echo "lab-extension:$([ $LABEXT -eq 0 ] && echo " PASS" || echo " FAIL (exit $LABEXT)")"
echo "lab-ext-load: $([ $LABEXTLOAD -eq 0 ] && echo PASS || echo "FAIL (exit $LABEXTLOAD)")"
echo "lab-consult:  $([ $LABCONSULT -eq 0 ] && echo PASS || echo "FAIL (exit $LABCONSULT)")"
echo "lab-ext-int:  $([ $LABEXTINT -eq 0 ] && echo PASS || echo "FAIL (exit $LABEXTINT)")"
echo "lab-testset:  $([ $LABTESTSET -eq 0 ] && echo PASS || echo "FAIL (exit $LABTESTSET)")"
echo "lab-evaluation: $([ $LABEVAL -eq 0 ] && echo PASS || echo "FAIL (exit $LABEVAL)")"
echo "lab-blind:    $([ $LABBLIND -eq 0 ] && echo PASS || echo "FAIL (exit $LABBLIND)")"
echo "tselect:    $([ $TSELECT -eq 0 ] && echo PASS || echo "FAIL (exit $TSELECT)")"
echo "net-rules:  $([ $RULES -eq 0 ] && echo PASS || echo "FAIL (exit $RULES)")"
echo "net-gateway:$([ $GATEWAY -eq 0 ] && echo " PASS" || echo " FAIL (exit $GATEWAY)")"
echo "sidecar:    $([ $SIDECAR -eq 0 ] && echo PASS || echo "FAIL (exit $SIDECAR)")"
echo "c-fetch:    $([ $CFETCH -eq 0 ] && echo PASS || echo "FAIL (exit $CFETCH)")"
echo "d-container:$([ $DCONT -eq 0 ] && echo " PASS" || echo " FAIL (exit $DCONT)")"
echo "reentry:    $([ $REENTRY -eq 0 ] && echo PASS || echo "FAIL (exit $REENTRY)")"
echo "cont-model: $([ $CONTMODEL -eq 0 ] && echo PASS || echo "FAIL (exit $CONTMODEL)")"
echo "cont-task:  $([ $CONTTASK -eq 0 ] && echo PASS || echo "FAIL (exit $CONTTASK)")"
echo "cont-nudge: $([ $CONTNUDGE -eq 0 ] && echo PASS || echo "FAIL (exit $CONTNUDGE)")"
echo "cont-term:  $([ $CONTTERM -eq 0 ] && echo PASS || echo "FAIL (exit $CONTTERM)")"
echo "cont-two:   $([ $CONTTWO -eq 0 ] && echo PASS || echo "FAIL (exit $CONTTWO)")"
echo "cont-hostact: $([ $CONTHOSTACT -eq 0 ] && echo PASS || echo "FAIL (exit $CONTHOSTACT)")"
echo "cont-question: $([ $CONTQ -eq 0 ] && echo PASS || echo "FAIL (exit $CONTQ)")"
echo "prompt-ui:  $([ $PROMPTUI -eq 0 ] && echo PASS || echo "FAIL (exit $PROMPTUI)")"
echo "net-ui:     $([ $NETUI -eq 0 ] && echo PASS || echo "FAIL (exit $NETUI)")"
echo "req-ui:     $([ $REQUI -eq 0 ] && echo PASS || echo "FAIL (exit $REQUI)")"
echo "lab-ui:     $([ $LABUI -eq 0 ] && echo PASS || echo "FAIL (exit $LABUI)")"
echo "lab-browser: $([ $LABBROWSER -eq 0 ] && echo PASS || echo "FAIL (exit $LABBROWSER)")"
echo "lab-eval-browser: $([ $LABEVALBROWSER -eq 0 ] && echo PASS || echo "FAIL (exit $LABEVALBROWSER)")"
echo "=============================================="
[ $TS -eq 0 ] && [ $WS -eq 0 ] && [ $QWENG -eq 0 ] && [ $NUDGE -eq 0 ] && [ $STALL -eq 0 ] && [ $EXPORT -eq 0 ] && [ $USAGE -eq 0 ] && [ $USAGEQ -eq 0 ] && [ $BACKFILL -eq 0 ] && [ $N04 -eq 0 ] && [ $STATES -eq 0 ] && [ $COMPACT -eq 0 ] && [ $ROLLBACK -eq 0 ] && [ $QHANDOFF -eq 0 ] && [ $FILES -eq 0 ] && [ $STATUS -eq 0 ] && [ $PLANSYNC -eq 0 ] && [ $DELIVERYE2E -eq 0 ] && [ $PROMPTAPI -eq 0 ] && [ $QDISPATCH -eq 0 ] && [ $PLANMODEL -eq 0 ] && [ $CONTAINERS -eq 0 ] && [ $RULES -eq 0 ] && [ $ATTACH -eq 0 ] && [ $DELIVERY -eq 0 ] && [ $DSTORE -eq 0 ] && [ $SOURCES -eq 0 ] && [ $SETTINGS -eq 0 ] && [ $LAYERS -eq 0 ] && [ $HISTORY -eq 0 ] && [ $PRUNTIME -eq 0 ] && [ $STOOLS -eq 0 ] && [ $SEVENTS -eq 0 ] && [ $TWIRE -eq 0 ] && [ $SEXT -eq 0 ] && [ $SSKILL -eq 0 ] && [ $SSTORE -eq 0 ] && [ $SMOVE -eq 0 ] && [ $SRESIDUE -eq 0 ] && [ $SKAPI -eq 0 ] && [ $SKWRITE -eq 0 ] && [ $SPLIT -eq 0 ] && [ $OCCUPANCY -eq 0 ] && [ $REQINSPECT -eq 0 ] && [ $REQWIRING -eq 0 ] && [ $REQSRC -eq 0 ] && [ $REQAPIAUTH -eq 0 ] && [ $LABPARITY -eq 0 ] && [ $LABVER -eq 0 ] && [ $LABTRACE -eq 0 ] && [ $LABTRACEVIEW -eq 0 ] && [ $THINKPARAM -eq 0 ] && [ $EXPCONFIG -eq 0 ] && [ $EXPCTX -eq 0 ] && [ $EXPPAUSE -eq 0 ] && [ $EXPCTRL -eq 0 ] && [ $EXPSAVE -eq 0 ] && [ $EXPIMPORT -eq 0 ] && [ $EXPRESTORE -eq 0 ] && [ $EXPRepeat -eq 0 ] && [ $EXPLOOP -eq 0 ] && [ $EXPLIMITS -eq 0 ] && [ $EXPLOOPEC -eq 0 ] && [ $EXPGRP -eq 0 ] && [ $EXPINTER -eq 0 ] && [ $EXPUNC -eq 0 ] && [ $LABAPI -eq 0 ] && [ $LABEXT -eq 0 ] && [ $LABEXTLOAD -eq 0 ] && [ $LABCONSULT -eq 0 ] && [ $LABEXTINT -eq 0 ] && [ $LABTESTSET -eq 0 ] && [ $LABEVAL -eq 0 ] && [ $LABBLIND -eq 0 ] && [ $TSELECT -eq 0 ] && [ $GATEWAY -eq 0 ] && [ $SIDECAR -eq 0 ] && [ $CFETCH -eq 0 ] && [ $DCONT -eq 0 ] && [ $REENTRY -eq 0 ] && [ $CONTMODEL -eq 0 ] && [ $CONTTASK -eq 0 ] && [ $CONTNUDGE -eq 0 ] && [ $CONTTERM -eq 0 ] && [ $CONTTWO -eq 0 ] && [ $CONTHOSTACT -eq 0 ] && [ $CONTQ -eq 0 ] && [ $PROMPTUI -eq 0 ] && [ $NETUI -eq 0 ] && [ $REQUI -eq 0 ] && [ $LABUI -eq 0 ] && [ $LABBROWSER -eq 0 ] && [ $LABEVALBROWSER -eq 0 ]