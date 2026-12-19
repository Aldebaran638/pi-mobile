// One decision: does a kill-style command target the Mobile host itself?
//
// This is a guard against a slip, not a security boundary. It reads the command line as text, so a
// determined author can phrase the same kill in a way this misses (a shell-built string, a script
// file, an alias). What it does guarantee: an isolated test port or a workspace path that happens to
// contain the project name is not mistaken for the host.
//
// Judged by target (pid, port, host entry file), never by words in the line: the workspace path
// contains "pi-mobile", which used to block every kill here, isolated test ports included.

const KILL = /\b(?:kill|pkill|killall|fuser|systemctl|pm2|kill-port)\b/;
// Only numbers that read as a port count: ":4790", "tcp:4790", "-ti:4790", "4790/tcp".
const PORTS = /(?:tcp:|-ti:|:)(\d{2,5})\b|\b(\d{2,5})\/tcp\b/g;

export type HostTargets = {
	pids: number[];
	ports: number[];
};

/** True when the command names a host process, a host port or a host entry file. */
export function targetsHost(command: string, targets: HostTargets) {
	if (!KILL.test(command)) return false;
	for (const match of command.matchAll(PORTS)) {
		const port = Number(match[1] ?? match[2]);
		if (targets.ports.includes(port)) return true;
	}
	if (targets.pids.some((pid) => new RegExp(`\\b${pid}\\b`).test(command))) return true;
	// A broad node kill would take the host with it; a bare name or path does not.
	if (/\b(?:pkill|killall)\b[^\n;]*\bnode\b/.test(command)) return true;
	if (/\b(?:supervisor\.mjs|recovery-page\.mjs)\b/.test(command)) return true;
	// A registered service name is a host target; the same word inside a path is not.
	return /\b(?:systemctl|pm2|service)\b[^\n;]*\bpi-mobile\b/.test(command);
}