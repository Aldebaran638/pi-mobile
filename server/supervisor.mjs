// Own the only TCP listener. Workers run the workspace Pi in separate processes on private Unix sockets.
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRecoveryPage } from "./recovery-page.mjs";
import { discard, healthy, prepare, promote, unchanged } from "./release.mjs";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pi-mobile-"));
const port = Number(process.env.PI_MOBILE_PORT);
const lifetime = new AbortController();
let issue;
let recovering = false;
let rapidExits = 0;
const children = new Set();
let serial = 0;
let active;
let updating = true;
let stopping = false;
const outage = createRecoveryPage({
	available: () => !!active,
	busy: () => updating || recovering || stopping,
	request: (command) => {
		if (command === "retry") void boot();
		else void recover();
	},
});

// Byte forwarding preserves upgrades, streaming responses and backpressure without parsing user data.
const gateway = net.createServer((client) => {
	if (!active) return outage.accept(client);
	const worker = net.connect(active.socket);
	client.on("error", () => worker.destroy()).on("close", () => worker.destroy());
	worker.on("error", () => client.destroy()).on("close", () => client.destroy());
	client.pipe(worker).pipe(client);
});

function request(worker, command, timeout = 30000) {
	return new Promise((resolve, reject) => {
		const child = worker.child;
		const id = ++serial;
		const timer = setTimeout(() => fail(new Error(`${command.kind} timed out`)), timeout);
		function cleanup() {
			clearTimeout(timer);
			child.off("exit", exited);
			child.off("message", receive);
		}
		function fail(error) {
			cleanup();
			reject(error);
		}
		function exited() {
			fail(new Error("Worker exited"));
		}
		function receive(msg) {
			if (msg.id !== id) return;
			cleanup();
			if (msg.error) reject(new Error(msg.error));
			else resolve(msg);
		}
		child.on("message", receive).once("exit", exited);
		child.send({ ...command, id }, (error) => {
			if (error) fail(error);
		});
	});
}

function probe(socket, resource) {
	return new Promise((resolve, reject) => {
		const req = http.get(
			{ socketPath: socket, path: resource, agent: false, signal: AbortSignal.timeout(5000) },
			(res) => {
				let bytes = 0;
				res.on("data", (chunk) => {
					bytes += chunk.length;
				});
				res.on("error", reject);
				res.on("end", () => (res.statusCode === 200 && bytes ? resolve() : reject(new Error(`Invalid ${resource}`))));
			},
		);
		req.on("error", reject);
	});
}

async function start(build) {
	if (stopping) throw new Error("Supervisor stopping");
	const socket = path.join(directory, `${++serial}.sock`);
	const child = fork(build.entry, [], {
		execArgv: ["--import", build.resolver],
		env: {
			...process.env,
			PI_MOBILE_SOCKET: socket,
			PI_MOBILE_RELEASE_WEB: build.web,
			PI_MOBILE_WORKSPACE: build.workspace,
		},
	});
	const worker = { child, socket, build };
	children.add(child);
	child.on("error", (err) => console.error("Worker error:", err.message));
	child.on("exit", () => {
		children.delete(child);
		fs.rmSync(socket, { force: true });
		if (active !== worker || stopping) return;
		active = undefined;
		console.error("Worker exited unexpectedly; no unconfirmed tools will be replayed");
		issue = "后端意外退出，已尝试恢复。不会自动重跑未确认的命令。";
		outage.record(issue);
		if (!updating) void recover(worker);
	});
	child.on("message", (msg) => {
		if (active !== worker) return;
		if (msg.kind === "restart") void update(msg.ticket);
		if (msg.kind === "status")
			child.send({
				kind: "reply",
				reply: msg.token,
				result: { version: build.id, source: build.fallback ? "snapshot" : "workspace", updating, issue },
			});
		if (msg.kind === "validate") void validate(worker, msg.token);
	});
	try {
		await request(worker, { kind: "probe" });
		await Promise.all(["/", "/app.js", "/styles.css"].map((file) => probe(socket, file)));
		return worker;
	} catch (error) {
		child.kill();
		throw error;
	}
}

async function recover(failed) {
	if (recovering || active || stopping) return;
	recovering = true;
	outage.record("正在检查可用快照");
	try {
		const builds = healthy();
		const preferred = builds[0]?.id;
		const recent = failed && Date.now() - failed.started < 30000;
		if (recent) rapidExits++;
		else rapidExits = 0;
		if (rapidExits > 2) {
			console.error("Recovery paused after repeated exits");
			outage.record("后端反复退出，已停止自动重试。请手动选择恢复方式。");
			return;
		}
		if (recent && !failed.build.fallback && builds[0]?.id === failed.build.id && builds.length > 1) builds.reverse();
		for (const build of builds) {
			try {
				const worker = await start(build);
				if (!worker.child.connected || stopping) throw new Error("Recovery unavailable");
				worker.started = Date.now();
				active = worker;
				if (preferred !== build.id) {
					try {
						promote(build);
					} catch {
						outage.record("无法保存回滚标记");
					}
				}
				console.log("Recovered worker", worker.child.pid, "from snapshot", build.id);
				return;
			} catch {
				outage.record("快照未通过健康检查");
			}
		}
		outage.record("暂无可用快照，请修复工作区后重新验证");
	} catch {
		outage.record("无法读取快照目录");
	} finally {
		recovering = false;
	}
}

async function validate(worker, token) {
	const reply = (result) => {
		if (worker.child.connected) worker.child.send({ kind: "reply", reply: token, result });
	};
	if (updating) return reply({ ok: false, reason: "已有更新或验证进行中" });
	updating = true;
	let build, probeWorker;
	try {
		build = await prepare(lifetime.signal);
		probeWorker = await start(build);
		await unchanged(build);
		reply({ ok: true, version: build.id });
	} catch (error) {
		reply({ ok: false, reason: error.message });
	} finally {
		probeWorker?.child.kill();
		if (build) await discard(build);
		updating = false;
		if (!active && !stopping) void recover(worker);
	}
}

async function update(ticket) {
	const old = active;
	if (!old || stopping) return;
	if (updating) {
		if (ticket) old.child.send({ kind: "cancel", ticket, reason: "已有更新进行中" });
		return;
	}
	updating = true;
	let next, build;
	try {
		build = await prepare(lifetime.signal);
		next = await start(build);
		// No new user work can enter the old worker once it acknowledges the handoff.
		console.log("Waiting for safe turn boundaries");
		const checkpoint = await request(old, { kind: "drain", ticket }, 65000);
		await request(next, { kind: "restore", checkpoint: checkpoint.sessions });
		await unchanged(build);
		if (active !== old || !old.child.connected || !next.child.connected || stopping)
			throw new Error("Candidate unavailable");
		promote(build, old.build);
		rapidExits = 0;
		next.started = Date.now();
		issue = undefined;
		active = next;
		next.child.send({ kind: "activate", ticket });
		old.child.kill();
		console.log("Updated worker", next.child.pid, "resumed", checkpoint.sessions.length);
	} catch (error) {
		next?.child.kill();
		if (build && (!next || active !== next)) await discard(build);
		// 候选进程一启动就退出，几乎都是源码装载失败（--check 不看 .mts 的 ESM 语法）。
		// 直接报“Worker exited”让人不知道发生了什么，所以换成人能看懂的说明。
		const reason = error.message === "Worker exited" ? "候选服务未能启动，源码装载失败" : error.message;
		issue = reason;
		console.error("Update cancelled:", reason);
		if (old.child.connected) old.child.send({ kind: "cancel", ticket, reason });
	} finally {
		updating = false;
		if (!active && !stopping) void recover(old);
	}
}

function shutdown() {
	stopping = true;
	lifetime.abort();
	gateway.close();
	for (const child of children) child.kill();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
process.on("SIGUSR2", () => void update());
process.on("exit", () => fs.rmSync(directory, { recursive: true, force: true }));
// Bind first: an occupied port must never cause another process to be stopped.
gateway.listen(port, process.env.PI_MOBILE_HOST || "0.0.0.0");
await once(gateway, "listening");
console.log("Listening", gateway.address().port);
await boot();

async function boot() {
	updating = true;
	outage.record("正在隔离构建、测试并验证候选服务");
	let initial;
	try {
		initial = await prepare(lifetime.signal);
		const worker = await start(initial);
		try {
			await unchanged(initial);
			if (!worker.child.connected || stopping) throw new Error("Startup interrupted");
			promote(initial);
			worker.started = Date.now();
			active = worker;
			issue = undefined;
		} catch (error) {
			worker.child.kill();
			throw error;
		}
	} catch (error) {
		if (initial) await discard(initial);
		if (stopping) return;
		issue = error.message.startsWith("隔离验证失败：") ? error.message : "候选服务未通过启动检查";
		outage.record(issue);
		console.error(issue);
		await recover();
	} finally {
		updating = false;
	}
	if (active) console.log("Ready", gateway.address().port, "worker", active.child.pid);
}
