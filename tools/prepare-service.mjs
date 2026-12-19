// Prepare a user service from an independent maintenance terminal. Never signal or take over a running server.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const workspace = path.dirname(import.meta.dirname);
const core = path.resolve(process.env.PI_SOURCE || path.dirname(workspace));
const home = os.homedir();
const service = path.join(home, ".config/systemd/user/pi-mobile.service");
const directory = path.join(home, ".local/share/pi-mobile/guardian");
const node = path.dirname(process.execPath);
for (const value of [home, node, workspace, core]) {
	if (!/^\/[\w./-]+$/.test(value)) throw new Error("Use absolute Linux paths without spaces or unit specifiers");
}
if (process.argv.length !== 2) throw new Error("Usage: node tools/prepare-service.mjs");
if (fs.existsSync(service) || fs.existsSync(directory))
	throw new Error("Existing guardian or service found. Nothing changed.");
for (const file of [
	path.join(core, "packages/coding-agent/src/experimental/source-resolver.ts"),
	path.join(workspace, "server/server.mts"),
])
	fs.accessSync(file, fs.constants.R_OK);
const files = ["run.sh", "server/supervisor.mjs", "server/release.mjs", "server/release-store.mjs", "server/recovery-page.mjs"];
for (const name of files)
	execFileSync(name === "run.sh" ? "/bin/bash" : process.execPath, [
		name === "run.sh" ? "-n" : "--check",
		path.join(workspace, name),
	]);
const unit = `[Unit]
Description=Pi Mobile supervisor
After=network.target
StartLimitIntervalSec=120
StartLimitBurst=3

[Service]
Type=simple
WorkingDirectory=${directory}
Environment=PATH=${node}:/usr/local/bin:/usr/bin:/bin
Environment=PI_SOURCE=${core}
Environment=PI_MOBILE_WORKSPACE=${workspace}
Environment=PI_MOBILE_PORT=4781
ExecStart=/bin/bash ${directory}/run.sh --supervise
Restart=on-failure
RestartSec=5
UMask=0077

[Install]
WantedBy=default.target
`;
fs.mkdirSync(path.dirname(service), { recursive: true, mode: 0o700 });
fs.mkdirSync(path.dirname(directory), { recursive: true, mode: 0o700 });
fs.mkdirSync(directory, { mode: 0o700 });
try {
	fs.mkdirSync(path.join(directory, "server"), { mode: 0o700 });
	for (const file of files)
		fs.copyFileSync(path.join(workspace, file), path.join(directory, file), fs.constants.COPYFILE_EXCL);
	fs.writeFileSync(service, unit, { mode: 0o600, flag: "wx", flush: true });
} catch (error) {
	fs.rmSync(directory, { recursive: true, force: true });
	throw error;
}
console.log("Prepared pi-mobile.service. No services were started, stopped, or enabled.");
