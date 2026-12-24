// The host self-destruction guard, judged by target rather than by words in the command line.
import assert from "node:assert/strict";
import { targetsHost, type HostTargets } from "../server/platform/host-guard.mts";

const targets: HostTargets = { pids: [1111, 2222], ports: [4780, 4781] };
const blocked = [
	"kill 1111",
	"kill -9 2222",
	"kill $(lsof -ti:4780)",
	"kill $(lsof -ti:tcp:4781)",
	"fuser -k 4780/tcp",
	"pkill -f node",
	"killall node",
	"kill -9 $(pgrep -f supervisor.mjs)",
	"systemctl restart pi-mobile",
];
const allowed = [
	// A workspace path that happens to contain the project name is not a host target.
	"cd /home/aldebaran/workspace/pi/pi-mobile && kill 2494148",
	"kill $(lsof -ti:4790)",
	"kill $(lsof -ti:tcp:4791)",
	"fuser -k 4791/tcp",
	"rm -rf /tmp/pimobile-test.log",
	"bash run-test.sh",
	"kill -- -1234",
];
for (const command of blocked) assert.equal(targetsHost(command, targets), true, `should block: ${command}`);
for (const command of allowed) assert.equal(targetsHost(command, targets), false, `should allow: ${command}`);
console.log(`PASS host guard: ${blocked.length} host targets blocked, ${allowed.length} workspace/test targets allowed`);