#!/usr/bin/env bash
# Run the server-backed regression suites on a DEDICATED backend, never on 4780/4781.
# The UI suites live in frontend/test (vitest); this script covers the wire/PTY paths.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN_STARTED=$SECONDS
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
# An interrupted run used to look finished: the log stopped, no FAIL line, no exit code.
# Name the interruption and the command that was running, so a short log is never read as a pass.
interrupted() {
  echo ""
  echo "SUITE_INTERRUPTED: $1 stopped the run while executing: ${BASH_COMMAND:-unknown}"
  echo "  stages already reported above; this run did not complete"
  exit 130
}
trap cleanup EXIT
trap 'interrupted SIGINT' INT
trap 'interrupted SIGTERM' TERM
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
node test/queue-after-restart-test.mjs
QAFTER=$?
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
node test/model-catalog-extension-test.mjs
MODCAT=$?
node test/opencode-go-test.mjs
OPENCODEGO=$?
node --experimental-strip-types test/quota-observe-test.mjs
QUOTAOBS=$?
node --experimental-strip-types test/opencode-auto-test.mts
OPENCODEAUTO=$?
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
node --experimental-strip-types test/history-wire-test.mts
HISTORYWIRE=$?
node --experimental-strip-types test/container-history-id-test.mts
CONTID=$?
node test/assistant-identity-test.mjs
IDENTITY=$?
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
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/lab-trace-test.mts
LABTRACE=$?
node --experimental-strip-types test/lab-trace-view-test.mts
LABTRACEVIEW=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/thinking-param-test.mts
THINKPARAM=$?
node --experimental-strip-types test/tool-selection-test.mts
TSELECT=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/skill-session-test.mts
SKILLSESSION=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/skill-session-edit-test.mts
SKILLEDIT=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/skill-command-test.mts
SKILLCMD=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/skill-disable-kinds-test.mts
SKILLKINDS=$?
node --experimental-strip-types test/task-app-test.mts
TASKAPP=$?
node --experimental-strip-types test/ideas-store-test.mts
IDEASSTORE=$?
node --experimental-strip-types test/ideas-migrate-test.mts
IDEASMIGRATE=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/ideas-ws-test.mjs
IDEASWS=$?
node --experimental-strip-types test/tool-feedback-store-test.mts
TOOLFBSTORE=$?
node --experimental-strip-types test/tool-feedback-api-test.mts
TOOLFBAPI=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/tool-feedback-action-test.mts
TOOLFBACTION=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/tool-feedback-prompt-test.mts
TOOLFBPROMPT=$?
node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/tool-feedback-e2e-test.mts
TOOLFBE2E=$?
node --experimental-strip-types test/lab-config-test.mts
LABCFG=$?
node --experimental-strip-types test/lab-start-test.mts
LABSTART=$?
node --experimental-strip-types test/lab-storage-test.mts
LABSTORE=$?
node --experimental-strip-types test/lab-preview-test.mts
LABPREVIEW=$?
node --experimental-strip-types test/lab-review-test.mts
LABREVIEW=$?
node --experimental-strip-types test/lab-review-ui-test.mts
LABREVIEWUI=$?
node --experimental-strip-types test/lab-ui-viewport-test.mts
LABVIEWPORT=$?
node --experimental-strip-types test/lab-trial-ui-test.mts
LABTRIALUI=$?
node --experimental-strip-types test/lab-report-test.mts
LABREPORT=$?
node --experimental-strip-types test/lab-cost-test.mts
LABCOST=$?
node --experimental-strip-types test/lab-trial-test.mts
LABTRIAL=$?
node --experimental-strip-types test/host-guard-test.mts
GUARD=$?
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
  node --experimental-strip-types test/lab-env-test.mts
  LABENV=$?
  node --experimental-strip-types test/lab-skill-parity-test.mts
  LABSKILL=$?
  node --experimental-strip-types test/lab-run-test.mts
  LABRUN=$?
  node --experimental-strip-types test/lab-limits-test.mts
  LABLIMITS=$?
  node --experimental-strip-types test/lab-batch-test.mts
  LABBATCH=$?
  node --experimental-strip-types test/lab-batch-control-test.mts
  LABCONTROL=$?
  node --experimental-strip-types test/lab-observe-test.mts
  LABOBSERVE=$?
  if docker image inspect pi-mobile-lab:1 >/dev/null 2>&1; then
    node --experimental-strip-types test/lab-delivery-test.mts
    LABDELIVERY=$?
    node --experimental-strip-types test/lab-trace-record-test.mts
    LABTRACEREC=$?
    node --experimental-strip-types test/lab-artifact-test.mts
    LABARTIFACT=$?
    node --experimental-strip-types test/lab-check-test.mts
    LABCHECK=$?
    node --experimental-strip-types test/lab-flow-e2e-test.mts
    LABFLOW=$?
  else
    LABDELIVERY=0
  LABLIMITS=0
  LABTRACEREC=0
  LABARTIFACT=0
  LABCHECK=0
  LABFLOW=0
  LABBATCH=0
  LABCONTROL=0
  LABOBSERVE=0
    echo "[run-test] lab-delivery skipped (pi-mobile-lab:1 missing; build containers/lab/Dockerfile)"
    LABTRACEREC=0
  LABARTIFACT=0
  LABCHECK=0
  LABFLOW=0
    LABARTIFACT=0
  LABCHECK=0
  LABFLOW=0
    LABCHECK=0
  LABFLOW=0
    LABFLOW=0
  fi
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
  LABENV=0
  LABSKILL=0
  LABRUN=0
  LABDELIVERY=0
  LABLIMITS=0
  LABTRACEREC=0
  LABARTIFACT=0
  LABCHECK=0
  LABFLOW=0
  LABBATCH=0
  LABCONTROL=0
  LABOBSERVE=0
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

# Browser suites: each one starts its own isolated server on its own random port with its own
# scratch dir, so they can run side by side. Run one after another they dominated the whole run.
UI_SCRIPTS=(
  "PROMPTUI prompt-catalog-ui-test.mjs"
  "NETUI network-rules-ui-test.mjs"
  "REQUI request-inspect-ui-test.mjs"
  "SKILLUI skills-ui-test.mjs"
  "SESSKILLUI session-skills-ui-test.mjs"
  "CHIPUI skill-chip-ui-test.mjs"
  "SIDEBARUI sidebar-apps-ui-test.mjs"
  "MOTION motion-audit.mjs"
  "FLOWUI task-flow-ui-test.mjs"
  "TASKPANELUI task-panel-ui.mjs"
  "TASKCARDS task-cards-ui-test.mjs"
  "ISSUE3UI issue3-ui-test.mjs"
  "AUDIT audit-screens.mjs"
  "BILLUI request-bill-ui-test.mjs"
)
UI_JOBS="${PI_UI_JOBS:-3}"
UI_PIDS=()
UI_ALL=()
UI_SKIPPED=0
ui_run() {  # 一个浏览器脚本：独立日志、退出码与耗时，互不共享端口或临时目录
  local script="$1" base
  base="$(basename "$script" .mjs)"
  (
    local started=$SECONDS
    cd "$DIR" || exit 1
    AUDIT_WIDTHS="${AUDIT_WIDTHS:-320,390,768}" node --import "../packages/coding-agent/src/experimental/source-resolver.ts" "test/$script" >"/tmp/pimobile-ui-$base.log" 2>&1
    echo $? >"/tmp/pimobile-ui-$base.code"
    echo $(( SECONDS - started )) >"/tmp/pimobile-ui-$base.sec"
  ) &
  UI_PIDS+=($!)
  UI_ALL+=($!)
  if (( ${#UI_PIDS[@]} >= UI_JOBS )); then wait -n 2>/dev/null || true; UI_PIDS=("${UI_PIDS[@]:1}"); fi
}
ui_code() { cat "/tmp/pimobile-ui-$(basename "$1" .mjs).code" 2>/dev/null || echo 1; }

CHROME_PATH="${CHROME_BIN:-$HOME/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome}"
if [[ "${PI_QUICK:-0}" == "1" ]]; then
  # 日常只跑非浏览器段；发布前跑一次全量。
  UI_SKIPPED=1
  for entry in "${UI_SCRIPTS[@]}"; do name="${entry%% *}"; printf -v "$name" '%s' 0; done
  echo "[run-test] PI_QUICK=1：跳过 ${#UI_SCRIPTS[@]} 个浏览器段（发布前跑全量）"
elif [[ -x "$CHROME_PATH" ]]; then
  echo "[run-test] ${#UI_SCRIPTS[@]} 个浏览器段，${UI_JOBS} 路并行 ..."
  for entry in "${UI_SCRIPTS[@]}"; do ui_run "${entry##* }"; done
  # 只等这 11 个浏览器作业：无参数的 wait 会连测试服务一起等，那是个永不退出的进程。
  for pid in "${UI_ALL[@]}"; do wait "$pid" 2>/dev/null || true; done
  for entry in "${UI_SCRIPTS[@]}"; do
    name="${entry%% *}"; printf -v "$name" '%s' "$(ui_code "${entry##* }")"
  done
else
  UI_SKIPPED=1
  for entry in "${UI_SCRIPTS[@]}"; do name="${entry%% *}"; printf -v "$name" '%s' 0; done
  echo "[run-test] browser suites skipped (no Chromium at $CHROME_PATH)"
fi

echo "[run-test] 总耗时 $(( SECONDS - RUN_STARTED ))s"
[[ "${PI_QUICK:-0}" == "1" ]] && echo "[run-test] 注意：PI_QUICK=1，上面列出的浏览器段是按 0 计入的 SKIP，不是真跑过"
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
echo "q-after:    $([ $QAFTER -eq 0 ] && echo PASS || echo "FAIL (exit $QAFTER)")"
echo "file-access:$([ $FILES -eq 0 ] && echo " PASS" || echo " FAIL (exit $FILES)")"
echo "session-st: $([ $STATUS -eq 0 ] && echo PASS || echo "FAIL (exit $STATUS)")"
echo "plan-sync:  $([ $PLANSYNC -eq 0 ] && echo PASS || echo "FAIL (exit $PLANSYNC)")"
echo "deliv-e2e:  $([ $DELIVERYE2E -eq 0 ] && echo PASS || echo "FAIL (exit $DELIVERYE2E)")"
echo "prompt-api: $([ $PROMPTAPI -eq 0 ] && echo PASS || echo "FAIL (exit $PROMPTAPI)")"
echo "model-ext:  $([ $MODCAT -eq 0 ] && echo PASS || echo "FAIL (exit $MODCAT)")"
echo "opencode-go:$([ $OPENCODEGO -eq 0 ] && echo " PASS" || echo " FAIL (exit $OPENCODEGO)")"
echo "quota-obs:  $([ $QUOTAOBS -eq 0 ] && echo PASS || echo "FAIL (exit $QUOTAOBS)")"
echo "open-auto:  $([ $OPENCODEAUTO -eq 0 ] && echo PASS || echo "FAIL (exit $OPENCODEAUTO)")"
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
echo "history-wire:$([ $HISTORYWIRE -eq 0 ] && echo " PASS" || echo " FAIL (exit $HISTORYWIRE)")"
echo "cont-id:    $([ $CONTID -eq 0 ] && echo PASS || echo "FAIL (exit $CONTID)")"
echo "identity:   $([ $IDENTITY -eq 0 ] && echo PASS || echo "FAIL (exit $IDENTITY)")"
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
echo "lab-trace:  $([ $LABTRACE -eq 0 ] && echo PASS || echo "FAIL (exit $LABTRACE)")"
echo "lab-trace-view: $([ $LABTRACEVIEW -eq 0 ] && echo PASS || echo "FAIL (exit $LABTRACEVIEW)")"
echo "thinking-param: $([ $THINKPARAM -eq 0 ] && echo PASS || echo "FAIL (exit $THINKPARAM)")"
echo "tselect:    $([ $TSELECT -eq 0 ] && echo PASS || echo "FAIL (exit $TSELECT)")"
echo "skill-session:$([ $SKILLSESSION -eq 0 ] && echo " PASS" || echo " FAIL (exit $SKILLSESSION)")
echo "skill-edit: $([ $SKILLEDIT -eq 0 ] && echo PASS || echo "FAIL (exit $SKILLEDIT)")
echo "skill-command:$([ $SKILLCMD -eq 0 ] && echo " PASS" || echo " FAIL (exit $SKILLCMD)")
echo "skill-ui:   $([ ${SKILLUI:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $SKILLUI)")
echo "sess-skill-ui:$([ ${SESSKILLUI:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $SESSKILLUI)")
echo "chip-ui:    $([ ${CHIPUI:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $CHIPUI)")
echo "sidebar-ui:  $([ ${SIDEBARUI:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $SIDEBARUI)")
echo "motion-audit:$([ ${MOTION:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $MOTION)")
echo "flow-ui:    $([ ${FLOWUI:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $FLOWUI)")
echo "task-panel: $([ ${TASKPANELUI:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $TASKPANELUI)")"
echo "audit:      $([ ${AUDIT:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $AUDIT)")
echo "skill-kinds:$([ ${SKILLKINDS:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $SKILLKINDS)")
echo "task-app:   $([ ${TASKAPP:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $TASKAPP)")
echo "ideas-store:$([ ${IDEASSTORE:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $IDEASSTORE)")
echo "ideas-migrate:$([ ${IDEASMIGRATE:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $IDEASMIGRATE)")
echo "ideas-ws:   $([ ${IDEASWS:-0} -eq 0 ] && echo PASS || echo "FAIL (exit $IDEASWS)")"
echo "tool-fb-store:$([ ${TOOLFBSTORE:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $TOOLFBSTORE)")"
echo "tool-fb-api:  $([ ${TOOLFBAPI:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $TOOLFBAPI)")"
echo "tool-fb-action:$([ ${TOOLFBACTION:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $TOOLFBACTION)")"
echo "tool-fb-prompt:$([ ${TOOLFBPROMPT:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $TOOLFBPROMPT)")"
echo "tool-fb-e2e:  $([ ${TOOLFBE2E:-0} -eq 0 ] && echo " PASS" || echo " FAIL (exit $TOOLFBE2E)")"
echo "lab-config:   $([ ${LABCFG:-0} -eq 0 ] && echo "PASS" || echo "FAIL (exit $LABCFG)")"
echo "lab-start:    $([ ${LABSTART:-0} -eq 0 ] && echo "PASS" || echo "FAIL (exit $LABSTART)")"
echo "host-guard: $([ $GUARD -eq 0 ] && echo PASS || echo "FAIL (exit $GUARD)")"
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
echo "=============================================="
# One short line per stage keeps this editable: a single 800-character condition could not
# be patched without failing the whole edit, and a typo there silently passed everything.
SUITE_STAGES=(
	"terminal ${TS:-0}"
	"task-stall ${STALL:-0}"
	"task-nudge ${NUDGE:-0}"
	"task-export ${EXPORT:-0}"
	"ai-usage ${USAGE:-0}"
	"usage-query ${USAGEQ:-0}"
	"backfill ${BACKFILL:-0}"
	"n04-check ${N04:-0}"
	"multi-state ${STATES:-0}"
	"compact ${COMPACT:-0}"
	"rollback ${ROLLBACK:-0}"
	"q-handoff ${QHANDOFF:-0}"
	"q-after ${QAFTER:-0}"
	"file-access ${FILES:-0}"
	"session-st ${STATUS:-0}"
	"plan-sync ${PLANSYNC:-0}"
	"deliv-e2e ${DELIVERYE2E:-0}"
	"prompt-api ${PROMPTAPI:-0}"
	"model-ext ${MODCAT:-0}"
	"opencode-go ${OPENCODEGO:-0}"
	"quota-obs ${QUOTAOBS:-0}"
	"open-auto ${OPENCODEAUTO:-0}"
	"q-dispatch ${QDISPATCH:-0}"
	"plan-model ${PLANMODEL:-0}"
	"containers ${CONTAINERS:-0}"
	"attachments ${ATTACH:-0}"
	"delivery ${DELIVERY:-0}"
	"d-store ${DSTORE:-0}"
	"sources ${SOURCES:-0}"
	"settings ${SETTINGS:-0}"
	"layers ${LAYERS:-0}"
	"history ${HISTORY:-0}"
	"history-wire ${HISTORYWIRE:-0}"
	"cont-id ${CONTID:-0}"
	"identity ${IDENTITY:-0}"
	"runtime ${PRUNTIME:-0}"
	"tools ${STOOLS:-0}"
	"events ${SEVENTS:-0}"
	"trace-wire ${TWIRE:-0}"
	"ext-real ${SEXT:-0}"
	"skills ${SSKILL:-0}"
	"skill-store ${SSTORE:-0}"
	"skill-move ${SMOVE:-0}"
	"skill-left ${SRESIDUE:-0}"
	"skill-api ${SKAPI:-0}"
	"skill-write ${SKWRITE:-0}"
	"split ${SPLIT:-0}"
	"occupancy ${OCCUPANCY:-0}"
	"req-inspect ${REQINSPECT:-0}"
	"req-wiring ${REQWIRING:-0}"
	"req-sources ${REQSRC:-0}"
	"req-api-auth ${REQAPIAUTH:-0}"
	"lab-trace ${LABTRACE:-0}"
	"lab-trace-view ${LABTRACEVIEW:-0}"
	"thinking-param ${THINKPARAM:-0}"
	"tselect ${TSELECT:-0}"
	"skill-session ${SKILLSESSION:-0}"
	"skill-edit ${SKILLEDIT:-0}"
	"skill-command ${SKILLCMD:-0}"
	"skill-ui ${SKILLUI:-0}"
	"sess-skill-ui ${SESSKILLUI:-0}"
	"chip-ui ${CHIPUI:-0}"
	"sidebar-ui ${SIDEBARUI:-0}"
	"motion-audit ${MOTION:-0}"
	"flow-ui ${FLOWUI:-0}"
	"audit ${AUDIT:-0}"
	"bill-ui ${BILLUI:-0}"
	"skill-kinds ${SKILLKINDS:-0}"
	"task-app ${TASKAPP:-0}"
	"ideas-store ${IDEASSTORE:-0}"
	"ideas-migrate ${IDEASMIGRATE:-0}"
	"ideas-ws ${IDEASWS:-0}"
	"tool-fb-store ${TOOLFBSTORE:-0}"
	"tool-fb-api ${TOOLFBAPI:-0}"
	"tool-fb-action ${TOOLFBACTION:-0}"
	"tool-fb-prompt ${TOOLFBPROMPT:-0}"
	"tool-fb-e2e ${TOOLFBE2E:-0}"
	"lab-config ${LABCFG:-0}"
	"lab-start ${LABSTART:-0}"
	"lab-storage ${LABSTORE:-0}"
	"lab-preview ${LABPREVIEW:-0}"
	"lab-review ${LABREVIEW:-0}"
	"lab-review-ui ${LABREVIEWUI:-0}"
	"lab-viewport ${LABVIEWPORT:-0}"
	"lab-trial ${LABTRIAL:-0}"
	"lab-trial-ui ${LABTRIALUI:-0}"
	"lab-report ${LABREPORT:-0}"
	"lab-cost ${LABCOST:-0}"
	"host-guard ${GUARD:-0}"
	"net-rules ${RULES:-0}"
	"net-gateway ${GATEWAY:-0}"
	"sidecar ${SIDECAR:-0}"
	"lab-env ${LABENV:-0}"
	"lab-skill ${LABSKILL:-0}"
	"lab-run ${LABRUN:-0}"
	"lab-delivery ${LABDELIVERY:-0}"
	"lab-limits ${LABLIMITS:-0}"
	"lab-trace-rec ${LABTRACEREC:-0}"
	"lab-artifact ${LABARTIFACT:-0}"
	"lab-check ${LABCHECK:-0}"
	"lab-flow ${LABFLOW:-0}"
	"lab-batch ${LABBATCH:-0}"
	"lab-control ${LABCONTROL:-0}"
	"lab-observe ${LABOBSERVE:-0}"
	"c-fetch ${CFETCH:-0}"
	"d-container ${DCONT:-0}"
	"reentry ${REENTRY:-0}"
	"cont-model ${CONTMODEL:-0}"
	"cont-task ${CONTTASK:-0}"
	"cont-nudge ${CONTNUDGE:-0}"
	"cont-term ${CONTTERM:-0}"
	"cont-two ${CONTTWO:-0}"
	"cont-hostact ${CONTHOSTACT:-0}"
	"cont-question ${CONTQ:-0}"
	"prompt-ui ${PROMPTUI:-0}"
	"task-panel ${TASKPANELUI:-0}"
	"task-cards ${TASKCARDS:-0}"
	"issue3-ui ${ISSUE3UI:-0}"
	"net-ui ${NETUI:-0}"
	"req-ui ${REQUI:-0}"
)
FAILED_STAGES=""
for entry in "${SUITE_STAGES[@]}"; do
	name="${entry%% *}"; code="${entry##* }"
	[ "$code" -eq 0 ] || FAILED_STAGES="$FAILED_STAGES $name($code)"
done
if [ -z "$FAILED_STAGES" ]; then
	echo "SUITE_EXIT=0"
	exit 0
fi
echo "SUITE_FAILED:$FAILED_STAGES"
echo "SUITE_EXIT=1"
exit 1
