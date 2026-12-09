#!/usr/bin/env bash
# 用与 run.sh 相同的 source resolver 跑一个 TS 测试脚本：
# 让 @earendil-works/* 落到 pi 源码（而不是过期 dist），扩展/SDK 行为才与线上一致。
set -euo pipefail
PI="${PI_STABLE:-/home/aldebaran/apps/pi-stable}"
[[ $# -ge 1 ]] || { echo "用法: $0 <test.mts> [args...]" >&2; exit 2; }
TARGET="$1"; shift
RESOLVER_URL="$(node -p 'require("node:url").pathToFileURL(process.argv[1]).href' "$PI/packages/coding-agent/src/experimental/source-resolver.ts")"
exec env PI_CODING_AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}" \
	node --experimental-strip-types --import "$RESOLVER_URL" "$TARGET" "$@"
