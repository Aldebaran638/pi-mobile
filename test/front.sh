#!/usr/bin/env bash
# 前端改动的秒级验证：类型 + 架构 + 组件测试。改一行前端就用这个，不要跑整套回归。
#
#   bash test/front.sh                     # 类型 + 架构 + 全部组件测试（约 6 秒）
#   bash test/front.sh taskBoard           # 只跑名字匹配的组件测试
#   bash test/front.sh --ui task-panel     # 再补一个真实浏览器段（约 30 秒）
#   bash test/front.sh --ui all            # 再补全部浏览器段（并行，发布前用）
#
# 后端相关段不在这里：它们和前端改动无关，发布前由 run-test.sh 统一跑。
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UI=""
if [[ "${1:-}" == "--ui" ]]; then UI="${2:-}"; shift 2; fi
FILTER="${1:-}"

cd "$DIR/frontend" || exit 2
STARTED=$SECONDS
./node_modules/.bin/tsc --noEmit || { echo "tsc: FAIL"; exit 1; }
node tools/check-architecture.mjs >/tmp/front-arch.log 2>&1 || { cat /tmp/front-arch.log; echo "架构检查: FAIL"; exit 1; }
if [[ -n "$FILTER" ]]; then
	./node_modules/.bin/vitest run "$FILTER" 2>&1 | tail -6
	STATUS=${PIPESTATUS[0]}
else
	./node_modules/.bin/vitest run 2>&1 | tail -6
	STATUS=${PIPESTATUS[0]}
fi
[[ $STATUS -eq 0 ]] || { echo "组件测试: FAIL"; exit 1; }

if [[ -n "$UI" ]]; then
	cd "$DIR" || exit 2
	if [[ "$UI" == "all" ]]; then
		# 每个段各起自己的隔离服务，所以可以并行；3 路时约 4 分钟。
		printf '%s\n' prompt-catalog-ui-test network-rules-ui-test request-inspect-ui-test skills-ui-test \
			session-skills-ui-test skill-chip-ui-test sidebar-apps-ui-test motion-audit \
			task-flow-ui-test task-panel-ui task-cards-ui-test issue3-ui-test audit-screens \
			| xargs -P "${PI_UI_JOBS:-3}" -I{} bash -c \
				'node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/{}.mjs >/tmp/front-ui-{}.log 2>&1 || { echo "浏览器段 {}: FAIL（/tmp/front-ui-{}.log）"; exit 1; }'
		[[ $? -eq 0 ]] || exit 1
	else
		# 短名（task-panel）与全名（task-panel-ui）都认
		script="test/$UI.mjs"
		[[ -f "$script" ]] || script="test/${UI}-ui.mjs"
		[[ -f "$script" ]] || { echo "找不到浏览器段: $UI"; exit 2; }
		node --import ../packages/coding-agent/src/experimental/source-resolver.ts "$script" || exit 1
	fi
fi
echo "前端验证通过 · $(( SECONDS - STARTED ))s"