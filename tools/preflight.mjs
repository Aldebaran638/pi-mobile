// Exercise a first boot with a temporary home, no external listener or real provider.
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { releaseStore } from "../server/release-store.mjs";

const workspace = path.dirname(import.meta.dirname);
const core = path.resolve(process.env.PI_SOURCE || path.dirname(workspace));

// The caller may retain only the tested release, never the mock agent or authentication state.
export async function preflight(retain) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-mobile-preflight-"));
	try {
		const agent = path.join(home, "agent");
		fs.mkdirSync(agent);
		const child = spawn("bash", ["run.sh", "--supervise"], {
			cwd: workspace,
			env: {
				HOME: home,
				PATH: process.env.PATH,
				PI_MOBILE_HOST: "127.0.0.1",
				PI_MOBILE_PORT: "0",
				PI_CODING_AGENT_DIR: agent,
				PI_SOURCE: core,
				PI_OFFLINE: "1",
			},
		});
		let output = "";
		for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output += chunk; });
		try {
			const deadline = Date.now() + 120000;
			while (!output.includes("Ready ") && child.exitCode === null && !child.signalCode && Date.now() < deadline) {
				if (output.includes("隔离验证失败") || output.includes("候选服务未通过")) break;
				await delay(100);
			}
			const port = output.match(/Ready (\d+) worker/)?.[1];
			if (!port) throw new Error(output.match(/隔离验证失败：[^\n]+/)?.[0] ?? "候选服务启动失败或超时");
			const base = `http://127.0.0.1:${port}`;
			const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
			const request = (file, headers = {}) => fetch(base + file, { headers, signal: AbortSignal.timeout(5000) });
			assert.equal((await request("/api/state")).status, 401);
			assert.equal((await request("/api/state", { Authorization: `Bearer ${token}` })).status, 200);
			const app = await (await request("/app.js")).text();
			assert.ok(app.includes("任务清单") && app.includes("确认执行"));
		} finally {
			if (child.exitCode === null && !child.signalCode) {
				child.kill();
				await once(child, "exit");
			}
		}
		console.log("PASS isolated workspace boot, authenticated API and task-mode frontend. No live changes.");
		if (retain) await retain(releaseStore(home, workspace, core, "0"));
	} finally {
		fs.rmSync(home, { recursive: true, force: true });
	}
}

if (process.argv[1] === import.meta.filename) await preflight();
