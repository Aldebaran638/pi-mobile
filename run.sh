#!/usr/bin/env bash
# Start the pi mobile server. Mirrors the environment used by the pi launcher
# (private-network bypass for LAN models, agent dir, tsx + monorepo tsconfig so
# we run the exact same pi source the CLI runs).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PI="${PI_STABLE:-/home/aldebaran/apps/pi-stable}"

export PI_CODING_AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
export PI_BYPASS_PRIVATE_NETWORK="${PI_BYPASS_PRIVATE_NETWORK:-1}"
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}localhost,127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,::1"
export no_proxy="$NO_PROXY"
PN="$HOME/.local/lib/pi/private-network.cjs"
if [[ -f "$PN" ]]; then
  export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require=$PN"
fi

exec "$PI/node_modules/.bin/tsx" --tsconfig "$PI/tsconfig.json" "$DIR/server.mts"
