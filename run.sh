#!/usr/bin/env bash
# Start the pi mobile server. Mirrors the environment used by the pi launcher
# (private-network bypass for LAN models, agent dir, node native TS stripping +
# the source resolver so we run the exact same pi source the CLI runs).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ ${1:-} == --supervise ]]; then
  PI="${PI_SOURCE:-$(dirname "$DIR")}"
  export PI_MOBILE_PORT="${PI_MOBILE_PORT:-4781}"
else
  PI="${PI_STABLE:-/home/aldebaran/apps/pi-stable}"
fi

export PI_CODING_AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
export PI_BYPASS_PRIVATE_NETWORK="${PI_BYPASS_PRIVATE_NETWORK:-1}"
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}localhost,127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,::1"
export no_proxy="$NO_PROXY"
PN="$HOME/.local/lib/pi/private-network.cjs"
if [[ -f "$PN" ]]; then
  export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require=$PN"
fi

# The source resolver applies the workspace aliases from pi's tsconfig so our
# @earendil-works/* imports land in pi source, never in a stale dist.
RESOLVER_URL="$(node -p 'require("node:url").pathToFileURL(process.argv[1]).href' "$PI/packages/coding-agent/src/experimental/source-resolver.ts")"
if [[ ${1:-} == --supervise ]]; then
  exec node "$DIR/server/supervisor.mjs" "$RESOLVER_URL"
fi
exec node --import "$RESOLVER_URL" "$DIR/server/server.mts"
