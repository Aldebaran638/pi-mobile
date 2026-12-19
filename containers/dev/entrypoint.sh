#!/bin/sh
# Seed container-local Pi config and the example project once; existing volume data is never overwritten.
# With PI_EGRESS_PROXY set, only that proxy may leave the container: everything else is rejected first.
set -e

setup_egress() {
	host=${PI_EGRESS_PROXY%%:*}
	port=${PI_EGRESS_PROXY##*:}
	ip=$(getent hosts "$host" | awk 'NR==1{print $1}')
	[ -n "$ip" ] || ip=$host
	iptables -F OUTPUT
	iptables -A OUTPUT -o lo -j ACCEPT
	iptables -A OUTPUT -d "$ip" -p tcp --dport "$port" -j ACCEPT
	iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
	iptables -A OUTPUT -j REJECT
}

if [ "$(id -u)" = "0" ]; then
	if [ -n "${PI_EGRESS_PROXY:-}" ]; then
		setup_egress
	fi
	# Everything below runs as the dev user so seeded files stay writable.
	exec runuser -u node -- "$0" "$@"
fi

mkdir -p "$HOME/.pi/agent"
if [ ! -f "$HOME/.pi/agent/models.json" ]; then
	cp /opt/pi-config/models.json /opt/pi-config/settings.json "$HOME/.pi/agent/"
fi
# Seed the Mobile collaboration extensions (task board, etc.) once; existing files are never overwritten.
if [ -d /opt/pi-config/extensions ]; then
	mkdir -p "$HOME/.pi/agent/extensions"
	cp -n /opt/pi-config/extensions/*.ts "$HOME/.pi/agent/extensions/" 2>/dev/null || true
fi
# jiti is externalized by the Pi bundle but needed to load extensions; seed it once.
if [ -d /opt/pi-config/jiti ] && [ ! -d /opt/pi/node_modules/jiti ]; then
	mkdir -p /opt/pi/node_modules
	cp -R /opt/pi-config/jiti /opt/pi/node_modules/jiti
	chmod -R a+rX /opt/pi/node_modules
fi
if [ -z "$(ls -A /workspace 2>/dev/null)" ]; then
	cp -R /opt/example-app/. /workspace/
fi

exec "$@"