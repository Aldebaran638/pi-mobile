// Real supervisor + WS + local scripted provider, isolated from the user's ports, model keys and sessions.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const root = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-handoff-"));
const job = path.join(scratch, "job");
const agent = path.join(scratch, "agent");
const home = path.join(scratch, "home");
for (const dir of [job, agent, home]) fs.mkdirSync(dir);
for (const name of [
	"server",
	"tools/prepare-service.mjs",
	"themes",
	"frontend/src",
	"frontend/test",
	"frontend/tools",
	"frontend/public",
	"frontend/package.json",
	"frontend/vite.config.ts",
	"frontend/index.html",
	"frontend/tsconfig.json",
	"test/checklist-test.mts",
	"test/ui-bridge-test.mts",
]) {
	fs.cpSync(path.join(root, name), path.join(scratch, name), { recursive: true });
}
fs.symlinkSync(path.join(root, "frontend/node_modules"), path.join(scratch, "frontend/node_modules"));
fs.symlinkSync(path.join(root, "node_modules"), path.join(scratch, "node_modules"));
fs.copyFileSync(path.join(root, "run.sh"), path.join(scratch, "run.sh"));
const requirements = path.join(scratch, "docs/requirements.md");
fs.mkdirSync(path.dirname(requirements));
fs.copyFileSync(path.join(root, "docs/requirements.md"), requirements);
const calls = [];
const script = [];
let releaseRead;
let releaseEdit;
const editing = new Promise((resolve) => {
	releaseEdit = resolve;
});
const reading = new Promise((resolve) => {
	releaseRead = resolve;
});
const responder = http.createServer(async (req, res) => {
	let body = "";
	for await (const chunk of req) body += chunk;
	const request = JSON.parse(body);
	calls.push(request);
	let step = script.shift() ?? "Unexpected invocation";
	// A dynamic step resolves the target from the nudge text, so generated ids need no hard-coding.
	if (step?.action === "tasks.update" && step.dynamic) {
		const target = [...request.messages].reverse().map((message) => JSON.stringify(message)).join("\n").match(/任务 · ([A-Z]\d+)/)?.[1];
		step = target ? { action: "tasks.update", input: { id: target, status: "done", result: step.verifyGoal ? "goal accepted" : "step verified", ...(step.verifyGoal ? {checks:[{passed:true,result:"Works",proof:"uploads/test.png"}]} : {}), next: "check remaining work" } } : "Unexpected invocation";
	}
	console.log("provider", request.model, typeof step === "string" ? step : step.action);
	const callId = `call_${calls.length}`;
	if (step.action === "read") await reading;
	if (step.input?.change?.text === "outdated edit") await editing;
	if (step === "hold") return;
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	if (step === "partial reply" || step === "partial tool") {
		const delta = step === "partial reply"
			? { role: "assistant", content: "Partial progress before maintenance" }
			: { role: "assistant", tool_calls: [{ index: 0, id: callId, type: "function",
				function: { name: "read", arguments: '{"path":"sample' } }] };
		res.write(`data: ${JSON.stringify({ id: callId, object: "chat.completion.chunk", created: 123, model: request.model,
			choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
		return;
	}
	const tool = typeof step !== "string";
	const delta = tool
		? {
				role: "assistant",
				tool_calls: [
					{
						index: 0,
						id: callId,
						type: "function",
						function: {
							name: step.action === "read" ? "read" : "tool_use",
							arguments: JSON.stringify(step.action === "read" ? step.input : step),
						},
					},
				],
			}
		: { role: "assistant", content: step };
	for (const [change, finish_reason] of [
		[delta, null],
		[{}, tool ? "tool_calls" : step === "truncated" ? "length" : "stop"],
	]) {
		res.write(
			`data: ${JSON.stringify({ id: `test-${calls.length}`, object: "chat.completion.chunk", created: 123, model: request.model, choices: [{ index: 0, delta: change, finish_reason }] })}\n\n`,
		);
	}
	res.end("data: [DONE]\n\n");
});
responder.listen(0, "127.0.0.1");
await once(responder, "listening");
const models = ["work", "planner", "custom"].map((id) => ({ id, name: id, reasoning: true, input: ["text", "image"] }));
fs.writeFileSync(
	path.join(agent, "models.json"),
	JSON.stringify({
		providers: {
			mock: {
				api: "openai-completions",
				baseUrl: `http://127.0.0.1:${responder.address().port}/v1`,
				apiKey: "mock",
				models,
			},
		},
	}),
);
fs.writeFileSync(
	path.join(agent, "settings.json"),
	JSON.stringify({
		defaultProvider: "mock",
		defaultModel: "work",
		collaboration: {
			normal: { model: "mock/work", thinkingLevel: "low" },
			plan: { model: "mock/planner", thinkingLevel: "high" },
		},
	}),
);
const guardian = path.join(home, ".local/share/pi-mobile/guardian");
const stage = () =>
	execFileSync(process.execPath, [path.join(scratch, "tools/prepare-service.mjs")], {
		cwd: scratch,
		env: { PATH: process.env.PATH, HOME: home, PI_SOURCE: path.dirname(root) },
		stdio: "pipe",
	});
stage();
assert.throws(stage, /Existing guardian/);
const unit = fs.readFileSync(path.join(home, ".config/systemd/user/pi-mobile.service"), "utf8");
assert.ok(unit.includes("Restart=on-failure") && unit.includes(`PI_MOBILE_WORKSPACE=${scratch}`));
function launch() {
	const svc = spawn("bash", ["run.sh", "--supervise"], {
		cwd: guardian,
		env: {
			PI_MOBILE_WORKSPACE: scratch,
			PATH: process.env.PATH,
			HOME: home,
			PI_MOBILE_PORT: "0",
			PI_MOBILE_HOST: "127.0.0.1",
			PI_SOURCE: path.dirname(root),
			PI_CODING_AGENT_DIR: agent,
			PI_OFFLINE: "1",
		},
	});
	for (const stream of [svc.stdout, svc.stderr])
		stream.on("data", (chunk) => {
			output += chunk;
		});
	return svc;
}
let output = "";
let svc = launch();
const sockets = [];
async function wait(fn) {
	for (let i = 0; i < 1500; i++) {
		const result = fn();
		if (result) return result;
		if (svc.exitCode !== null) break;
		await sleep(40);
	}
	throw new Error(`timeout: ${fn}\n${output.slice(-1800)}`);
}
try {
	const [, port] = await wait(() => output.match(/Ready (\d+) worker/));
	const releases = path.join(home, ".pi-mobile/releases");
	const versions = path.join(releases, fs.readdirSync(releases)[0]);
	const healthy = () => JSON.parse(fs.readFileSync(path.join(versions, "healthy.json"), "utf8"));
	const [initialRelease] = healthy();
	assert.equal(fs.existsSync(path.join(scratch, "frontend/dist")), false);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const connect = async (role = "operator", endpoint = `http://127.0.0.1:${port}`) => {
		const ws = new WebSocket(`${endpoint.replace(/^http:/, "ws:")}/ws?token=${token}`);
		sockets.push(ws);
		const frames = [];
		ws.on("message", (data) => {
			const frame = JSON.parse(data);
			if (frame.type === "error" || frame.type === "ui-notify" || frame.event?.message?.isError)
				console.log("diagnostic", frame.message ?? frame.event?.message?.content);
			if (role === "operator" && frame.type === "ui-select" && frame.options.includes("Allow once"))
				ws.send(
					JSON.stringify({
						type: "ui-select-answer",
						id: frame.id,
						sessionFile: frame.sessionFile,
						value: "Allow once",
					}),
				);
			frames.push(frame);
		});
		const take = async (type, match = () => true) =>
			wait(() => {
				const index = frames.findIndex((f) => f.type === type && match(f));
				if (index >= 0) return frames.splice(index, 1)[0];
			});
		await take("hello");
		return { ws, take, send: (msg) => ws.send(JSON.stringify(msg)) };
	};
	let client = await connect();
	client.send({ type: "new-session", cwd: job, requestId: "test" });
	const fresh = await client.take("hello");
	const file = fresh.state.sessionFile;
	assert.equal(fresh.state.sessionTitle, "新会话");
	client.send({ type: "prompt", text: "/tasks import" });
	await client.take("error", (frame) => frame.message.includes("空会话尚未保存"));
	assert.equal(calls.length, 0);
	const reopen = async () => {
		client = await connect();
		client.send({ type: "open", sessionFile: file, cwd: job, requestId: "again" });
		return client.take("hello");
	};
	const prompt = (text) => client.send({ type: "prompt", text });
	const settled = () => client.take("event", (f) => f.event.type === "agent_settled");
	script.push(
		{ action: "question.ask", input: { questions: [{ question: "One?" }, { question: "Two?" }] } },
		"Answered",
	);
	prompt("Questions");
	const batch = await client.take("ui-batch");
	assert.equal(batch.questions.length, 2, "a batch arrives in one frame");
	assert.equal((await queuedSnapshot(client)).state.sessionTitle, "Questions");
	client.ws.close();
	assert.equal((await reopen()).state.sessionTitle, "Questions");
	console.log("PASS fresh session title, first user message and reconnect");
	assert.equal((await client.take("ui-batch")).id, batch.id, "the same batch is replayed on reconnect");
	// One submission for the whole batch; the phone may move between questions before sending it.
	client.send({ type: "ui-batch-answer", sessionFile: file, id: batch.id, answers: [
		{ status: "answered", answer: "one", option: 1 },
		{ status: "answered", answer: "two" },
	] });
	const answer = (id) =>
		client.send({ type: "ui-question-answer", sessionFile: file, id, answer: { status: "answered", answer: "yes" } });
	await settled();
	assert.equal(calls.length, 2);
	client.send({ type: "plan-mode" });
	await client.take("plan-state", (m) => m.active);
	assert.equal((await queuedSnapshot(client)).board.mode, "off");
	script.push({ action: "tasks.draft", input: { read: true } }, { action: "tasks.draft", input: {
		revision: fresh.board.revision, previous: null,
		requirements: [{ goal: "Build the feature", outcome: "Usable", steps: ["Implement"], acceptance: ["Works"] }],
	} }, "Ready for review");
	prompt("Plan");
	await settled();
	const review = await client.take("ui-select", (f) => f.execution);
	assert.equal(review.execution.model, "mock/work");
	assert.equal(review.execution.draftId, (await queuedSnapshot(client)).board.plan.id);
	assert.equal(calls.at(-1).model, "planner");
	script.push({ action: "tasks.update", dynamic: true }, "Step done", { action: "tasks.update", dynamic: true, verifyGoal: true }, "Executed");
	client.send({
		type: "ui-select-answer",
		sessionFile: file,
		id: review.id,
		value: { choice: "批准并执行", model: "mock/custom", thinkingLevel: "low" },
	});
	await settled();
	await settled();
	const finishedPlan = (await client.take("task-state", frame => frame.board.run?.state === "finished")).board;
	assert.equal(finishedPlan.mode, "on");
	assert.ok(finishedPlan.project.find(row => !row.parent).checks[0].passed);
	assert.equal(calls.at(-1).model, "custom");
	console.log("PASS approved draft starts scoped work and verifies the parent");
	const items = [{ text: "verify", status: "pending" }];
	script.push(
		{ action: "tasks.update", input: { items } },
		"Partial",
		{ action: "tasks.update", dynamic: true },
		"Complete",
	);
	prompt("Work");
	await settled();
	await settled();
	// Count the calls instead of hard-coding the total: an idle run must stop growing, and each
	// scripted reply may only reach the model once.
	const beforeIdle = calls.length;
	await sleep(400);
	assert.equal(calls.length, beforeIdle, "an idle task run does not keep calling the model");
	const delivered = (await queuedSnapshot(client)).history.filter(item => item.kind === "assistant");
	for (const text of ["Partial", "Complete"])
		assert.equal(delivered.filter(item => item.parts.some(part => part.text === text)).length, 1, `${text} persisted once`);
	const afterWork = calls.length;
	// Later phases assert "no extra call" against this baseline instead of a fixed total.
	const baseline = { calls: afterWork, floor: 8 };
	const at = (n) => baseline.calls + (n - baseline.floor);
	const entry = path.join(scratch, "server/server.mts");
	fs.renameSync(entry, entry + ".bak");
	svc.kill("SIGUSR2");
	await wait(() => output.includes("Update cancelled"));
	fs.renameSync(entry + ".bak", entry);
	assert.equal(client.ws.readyState, WebSocket.OPEN);
	fs.writeFileSync(path.join(job, "sample.txt"), "sample data");
	const other = await connect();
	other.send({ type: "new-session", cwd: job, requestId: "background" });
	await other.take("hello");
	script.push(
		{ action: "read", input: { path: "sample.txt" } },
		{ action: "mobile.restart", input: {} },
		"Resumed",
		"Also resumed",
	);
	other.send({ type: "prompt", text: "Read sample" });
	await wait(() => calls.length === at(9));
	const queued = (client, count) =>
		client.take(
			"event",
			(f) => f.event.type === "queue_update" && f.event.steering.length + f.event.followUp.length === count,
		);
	other.send({ type: "prompt", text: "queued across handoff", queue: "steer" });
	await queued(other, 1);
	prompt("Restart");
	const approval = await client.take("ui-confirm");
	assert.equal(approval.permission, true);
	assert.match(approval.title, /更新 Pi Mobile/);
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: approval.id, value: true });
	await wait(() => output.includes("Waiting for safe turn boundaries"));
	await sleep(150);
	releaseRead();
	await wait(() => output.includes("Updated worker"));
	assert.match(output, /Updated worker \d+ resumed 2/);
	await wait(() => calls.length === at(12));
	const snapshot = await reopen();
	assert.equal(snapshot.state.sessionFile, file);
	const resumed = calls.slice(-2);
	assert.match(JSON.stringify(resumed.find((c) => c.model === "custom").messages), /更新已通过启动检查/);
	const background = JSON.stringify(resumed.find((c) => c.model === "work").messages);
	assert.match(background, /sample data/);
	assert.match(background, /后端维护结束/);
	assert.match(background, /queued across handoff/);
	await sleep(300);
	assert.equal(calls.length, at(12));
	console.log("PASS reconnect, question batch, execution model, checklist, rollback and single-port restart");

	// Simulate a power loss after acknowledgement, then again after the first delivery. Only kill
	// the test's private worker. The supervisor and the phone reconnect on the same TCP port.
	const crash = async () => {
		const workers = [...output.matchAll(/(?:Updated|Recovered) worker (\d+)/g)];
		const pid = Number(workers.at(-1)?.[1]);
		assert.ok(pid > 1);
		const pauses = output.split("Recovery paused").length;
		const recoveries = output.split("Recovered worker").length;
		const closed = once(client.ws, "close");
		process.kill(pid, "SIGKILL");
		await closed;
		await wait(
			() => output.split("Recovered worker").length > recoveries || output.split("Recovery paused").length > pauses,
		);
		if (output.split("Recovery paused").length > pauses) {
			const url = `http://127.0.0.1:${port}/_recovery/rollback`;
			const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
			assert.equal(response.status, 200);
			await wait(() => output.split("Recovered worker").length > recoveries);
		}
	};
	const spool = path.join(home, ".pi-mobile/queues");
	script.push("hold");
	prompt("interrupted");
	await wait(() => calls.length === at(13));
	for (const [i, queue] of ["followUp", "steer", "followUp"].entries()) {
		const data = Buffer.from(`sample-${i}`).toString("base64");
		client.send({ type: "prompt", text: "identical", queue, files: [{ name: "doc.txt", mime: "text/plain", data }] });
		await queued(client, i + 1);
	}
	const before = (await queuedSnapshot(client)).queue;
	async function queuedSnapshot(phone) {
		phone.send({ type: "hello" });
		return phone.take("hello");
	}
	assert.equal(new Set([...before.steeringItems, ...before.followUpItems].map((item) => item.id)).size, 3);
	const paths = [...before.steeringItems, ...before.followUpItems].map((item) => item.files[0].path);
	assert.deepEqual(
		paths.map((file) => fs.readFileSync(path.join(job, file), "utf8")),
		["sample-1", "sample-0", "sample-2"],
	);
	const saved = fs.readdirSync(spool);
	assert.equal(saved.length, 1);
	const journal = path.join(spool, saved[0]);
	const original = fs.readFileSync(journal);
	assert.equal(fs.statSync(journal).mode & 0o777, 0o600);
	await crash();
	assert.equal(healthy()[0], initialRelease, "rapid failure must restore the previous healthy version");
	assert.deepEqual((await reopen()).queue, before);
	const choose = async (index) => {
		const dialog = await client.take("ui-select", (m) => m.title.includes("排队消息"));
		client.send({ type: "ui-select-answer", sessionFile: file, id: dialog.id, value: dialog.options[index] });
		await client.take("ui-dismiss", (m) => m.id === dialog.id);
	};
	await choose(1);
	assert.equal(calls.length, at(13));
	prompt("/queue");
	script.push("hold");
	await choose(0);
	await wait(() => calls.length === at(14));
	assert.match(JSON.stringify(calls.at(-1).messages), /identical/);
	assert.equal(JSON.parse(fs.readFileSync(journal)).followUp.length, 2);
	// Model an exit between the user entry append and atomic queue replacement.
	fs.writeFileSync(journal, original);
	await crash();
	const after = (await reopen()).queue;
	assert.deepEqual(after.steeringItems, []);
	assert.deepEqual(after.followUpItems, before.followUpItems);
	script.push("one", "two");
	await choose(0);
	await settled();
	assert.equal(calls.length, at(16));
	assert.equal(fs.existsSync(journal), false);
	const done = await queuedSnapshot(client);
	assert.equal(done.history.filter((item) => item.kind === "user" && item.text.startsWith("identical")).length, 3);
	assert.deepEqual(done.queue.followUpItems, []);
	console.log("PASS crash recovery, durable attachments, manual wake-up, stale receipt and ordered delivery");

	const image = {
		name: "same.png",
		mime: "image/png",
		isImage: true,
		data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
	};
	script.push("hold");
	prompt("pause me");
	await wait(() => calls.length === at(17));
	for (const queue of ["followUp", "steer"]) client.send({ type: "prompt", text: "same", files: [image], queue });
	const both = (
		await client.take(
			"event",
			(f) => f.event.type === "queue_update" && f.event.steering[0] === "same" && f.event.followUp[0] === "same",
		)
	).event;
	assert.notEqual(both.steeringItems[0].files[0].path, both.followUpItems[0].files[0].path);
	client.send({ type: "abort" });
	await settled();
	client.send({ type: "refresh", requestId: "test-refresh" });
	const paused = (await client.take("hello")).queue;
	assert.deepEqual(paused.steeringItems, both.steeringItems);
	assert.deepEqual(paused.followUpItems, both.followUpItems);
	assert.equal(calls.length, at(17));
	prompt("/queue");
	script.push("image one", "image two");
	await choose(0);
	await settled();
	assert.equal(calls.length, at(19));
	assert.match(JSON.stringify(calls.at(-1).messages), /data:image\/png;base64/);
	assert.equal(fs.existsSync(journal), false);
	script.push("hold");
	prompt("cancel me");
	await wait(() => calls.length === at(20));
	client.send({ type: "prompt", text: "never run", queue: "followUp" });
	await client.take("event", (f) => f.event.type === "queue_update" && f.event.followUp[0] === "never run");
	client.send({ type: "abort" });
	await settled();
	prompt("/queue");
	await choose(2);
	assert.deepEqual((await queuedSnapshot(client)).queue.followUpItems, []);
	assert.equal(fs.existsSync(journal), false);
	assert.equal(calls.length, at(20));
	console.log("PASS stop without auto-resume, duplicate images, refresh and explicit discard");

	// Simulate an unwritable queue directory without depending on UID or filesystem permissions.
	fs.renameSync(spool, `${spool}.bak`);
	fs.writeFileSync(spool, "not a directory");
	script.push("hold");
	prompt("disk failure");
	await wait(() => calls.length === at(21));
	client.send({ type: "prompt", text: "keep in memory", queue: "followUp" });
	await client.take("error", (frame) => frame.message.includes("队列保存失败"));
	client.send({ type: "abort" });
	await settled();
	client.send({ type: "close", requestId: "unsafe-close" });
	await client.take("error", (frame) => frame.requestId === "unsafe-close" && frame.message.includes("未能落盘"));
	assert.deepEqual((await queuedSnapshot(client)).queue.followUp, ["keep in memory"]);
	fs.unlinkSync(spool);
	fs.renameSync(`${spool}.bak`, spool);
	prompt("/queue");
	await choose(2);
	assert.deepEqual((await queuedSnapshot(client)).queue.followUp, []);
	assert.equal(calls.length, at(21));
	console.log("PASS storage failures are visible and cannot silently discard queued input");

	// Import the real project checklist into this disposable session, not the live Mobile service.
	const markdown = fs.readFileSync(requirements, "utf8");
	const rows = [...markdown.matchAll(/^- \[([ x])\] ([A-Z]\d+) (.+)$/gm)];
	const savedProjects = () =>
		fs
			.readFileSync(file, "utf8")
			.trimEnd()
			.split("\n")
			.map((line) => JSON.parse(line))
			.filter((entry) => entry.customType === "mobile-requirements");
	const select = (dialog, prefix) => {
		const value = dialog.options.find((option) => option.startsWith(prefix));
		assert.ok(value, `missing option ${prefix}`);
		client.send({ type: "ui-select-answer", sessionFile: file, id: dialog.id, value });
	};
	prompt("/tasks import");
	await client.take("ui-notify", (frame) => frame.message.startsWith(`新增 ${rows.length} 项`));
	const documented = new Set(rows.map((row) => row[2]));
	const imported = savedProjects().at(-1).data.items.filter((item) => item.id !== "P01" && documented.has(item.id));
	assert.deepEqual(imported.map((item) => item.id).sort(), [...documented].sort());
	for (const [i, item] of imported.entries()) {
		assert.equal(item.text, rows[i][3]);
		assert.equal(item.status, rows[i][1] === "x" ? "done" : item.id.startsWith("L") ? "blocked" : "pending");
	}
	prompt("/tasks");
	select(await client.take("ui-select"), "T ·");
	select(await client.take("ui-select"), "T01 ");
	select(await client.take("ui-select"), "进行中");
	await client.take("ui-notify", (frame) => frame.message.includes("T01 已标记为进行中"));
	await crash();
	await reopen();
	prompt("/tasks import");
	await client.take("ui-notify", (frame) => frame.message.startsWith("新增 0 项") && frame.message.includes("T01"));
	const savesBeforeDuplicate = savedProjects().length;
	assert.equal(
		savedProjects()
			.at(-1)
			.data.items.find((item) => item.id === "T01").status,
		"active",
	);
	fs.appendFileSync(requirements, "\n## T · Test\n- [ ] T01 Duplicate\n");
	prompt("/tasks import");
	await client.take("error", (frame) => frame.message.includes("重复任务编号 T01"));
	assert.equal(savedProjects().length, savesBeforeDuplicate, "a duplicate import writes nothing");
	fs.writeFileSync(requirements, markdown);
	assert.equal(calls.length, at(21));
	script.push({ action: "tasks.update", input: { id: "T01", status: "done" } }, "Recorded");
	prompt("Mark T01 done");
	await settled();
	assert.equal(
		savedProjects()
			.at(-1)
			.data.items.find((item) => item.id === "T01").status,
		"done",
	);
	assert.equal(calls.length, at(23));
	const protectedTask = imported.find((item) => item.id.startsWith("L"));
	const status = protectedTask.status === "done" ? "pending" : "done";
	script.push({ action: "tasks.update", input: { id: protectedTask.id, status } }, "Refused");
	const savesBeforeRefusal = savedProjects().length;
	prompt("Try changing the protected deployment task");
	await settled();
	assert.match(JSON.stringify(calls.at(-1).messages), /上线项目只能由用户/);
	assert.equal(savedProjects().length, savesBeforeRefusal, "a protected task is not written");
	assert.equal(calls.length, at(25));
	console.log(
		`PASS ${rows.length} requirements, phone edits, reimport after crash, duplicate rejection and AI progress`,
	);

	const tablet = await connect("observer");
	tablet.send({ type: "open", cwd: job, sessionFile: file, requestId: "tablet" });
	let current = (await tablet.take("hello")).board;
	const initial = current;
	const notes = async (phone, requestId, change) => {
		phone.send({ type: change ? "ideas-save" : "ideas-get", cwd: job, sessionFile: file, requestId, change });
		return phone.take("ideas-result", frame => frame.requestId === requestId);
	};
	const empty = (await notes(client, "empty")).snapshot;
	assert.deepEqual(empty.items, []);
	const privateText = "do-not-forward-this-private-note";
	const change = { ...empty, items: [{ id: "b".repeat(32), text: privateText }] };
	const updated = (await notes(client, "save", change)).snapshot;
	assert.equal((await tablet.take("ideas-changed")).revision, updated.revision);
	assert.deepEqual((await notes(tablet, "sync")).snapshot.items, change.items);
	assert.match((await notes(tablet, "stale", change)).error, /未覆盖/);
	assert(!fs.readFileSync(file, "utf8").includes(privateText));
	let edits = 0;
	async function edit(phone, change, revision = current.revision, list = "project") {
		const requestId = `edit-${++edits}`;
		phone.send({ type: "task-edit", sessionFile: file, requestId, revision, edit: { list, change } });
		const result = await phone.take("task-result", (m) => m.requestId === requestId);
		if (!result.error) {
			current = result.board;
			const other = phone === client ? tablet : client;
			const update = await other.take("task-state", (m) => m.board.revision === current.revision);
			assert.deepEqual(update.board, current);
		}
		return result.error;
	}
	const editableGroup = current.project.find((row) => row.id === "T01").group;
	const beforeAdd = new Set(current.project.map((row) => row.id));
	assert.equal(await edit(client, { kind: "add", text: "new item", group: editableGroup }), undefined);
	// The new row lands inside its group, not at the end of the tree.
	const id = current.project.find((row) => !beforeAdd.has(row.id)).id;
	const children = () => current.project.filter((row) => row.parent === id).map((row) => row.id);
	assert.match(await edit(tablet, { kind: "delete", id }, initial.revision), /清单已变化/);
	assert.equal(await edit(tablet, { kind: "rename", id, text: "renamed item" }), undefined);
	assert.equal(await edit(client, { kind: "split", id, parts: ["first", "second"] }), undefined);
	assert.deepEqual(children().length, 2);
	const childRows = () => current.project.filter((row) => children().includes(row.id));
	assert.deepEqual(childRows().map((row) => row.text), ["first", "second"]);
	assert.equal(await edit(tablet, { kind: "move", id: children()[0], direction: "down" }), undefined);
	assert.deepEqual(childRows().map((row) => row.text), ["second", "first"]);
	assert.match(await edit(client, { kind: "delete", id }), /子项/);
	for (const child of children()) assert.equal(await edit(client, { kind: "delete", id: child }), undefined);
	assert.equal(await edit(tablet, { kind: "status", id, status: "blocked" }), undefined);
	assert.equal(current.project.find((row) => row.id === id).status, "blocked");
	assert.match(await edit(client, { kind: "delete", id: protectedTask.id }), /上线项目/);
	assert.match(await edit(client, { kind: "split", id, parts: ["one"] }), /无效任务/);
	assert.deepEqual(current.steps, []);
	assert.equal(await edit(client, { kind: "add", text: "new step", parent: id }), undefined);
	const added = current.project.find((row) => row.text === "new step");
	assert.equal(added.parent, id);
	assert.equal(await edit(client, { kind: "delete", id: added.id }), undefined);
	assert.equal(calls.length, at(25));
	// A user changes a row while the model is generating an older write.
	const tool = (input) => ({ action: "tasks.update", input });
	script.push(
		tool({ list: "project", change: { kind: "rename", id, text: "outdated edit" } }),
		tool({ read: true }),
		tool({ list: "project", change: { kind: "status", id, status: "done" } }),
		"Recorded after read",
	);
	prompt("update using current data");
	await wait(() => calls.length === at(26));
	assert.equal(await edit(tablet, { kind: "rename", id, text: "from tablet" }), undefined);
	releaseEdit();
	await settled();
	assert.match(JSON.stringify(calls.at(-1).messages), /清单已被用户修改/);
	const changed = await tablet.take(
		"task-state",
		(frame) => frame.board.project.find((row) => row.id === id)?.status === "done",
	);
	assert.equal(changed.board.project.find((row) => row.id === id).text, "from tablet");
	assert.equal(calls.length, at(29));
	await crash();
	const afterCrash = await reopen();
	assert.deepEqual(afterCrash.board, changed.board);
	assert(!JSON.stringify(calls).includes(privateText));
	assert.deepEqual((await notes(client, "after-crash")).snapshot.items, change.items);
	console.log("PASS private ideas sync and crash recovery, stale write rejected, no session or model content");
	assert.equal(afterCrash.board.mode, "on");
	console.log("PASS two-device sync, stale edits, model refresh, steps and project across crash");

	const step = (id, status) =>
		tool({
			list: "project",
			change: { kind: "status", id, status, result: `verified ${id}`, next: "check remaining work" },
		});
	const setMode = async (enabled) => {
		client.send({ type: "task-mode", sessionFile: file, enabled });
		return (await client.take("task-state", (frame) => frame.board.mode === (enabled ? "on" : "off"))).board;
	};
	// Task mode is opt-in: without it a checklist update never becomes a standing instruction.
	assert.equal((await setMode(true)).mode, "on");
	// One model call adds the whole batch, so the run's scope covers every generated id.
	const sequence = ["blocked", "pending", "pending", "pending", "pending", "pending"].map((status, i) => ({
		text: `item ${i + 1}`,
		status,
	}));
	script.push(tool({ items: sequence }), "truncated");
	// The nudge names the row to work on, so generated ids never need to be hard-coded here.
	for (let i = 0; i < 5; i++) script.push({ action: "tasks.update", dynamic: true }, "verified");
	prompt("Complete the entire checklist");
	const pausedRun = await client.take("task-state", (frame) => frame.board.run?.reason.includes("其余任务阻塞"));
	const verified = pausedRun.board.project.filter(row => pausedRun.board.run.scope.includes(row.id) && row.result === "step verified");
	assert.equal(verified.length, 5, "five items were verified");
	assert.equal(verified.at(-1).next, "check remaining work");
	assert.ok(verified.every((row) => row.status === "done"), "verified rows keep their done status");
	assert.equal(calls.length, at(41));
	const commands = async (kind, list = "project") => {
		const requestId = `command-${++edits}`;
		const { board } = await queuedSnapshot(client);
		client.send({
			type: "task-edit",
			sessionFile: file,
			requestId,
			revision: board.revision,
			edit: { list, change: { kind } },
		});
		const result = await client.take("task-result", (frame) => frame.requestId === requestId);
		assert.equal(result.error, undefined);
		return result.board;
	};
	// End the blocked scope explicitly before requesting an unrelated full-board run.
	assert.equal((await commands("cancel")).run.state, "cancelled");
	script.push("no progress", "still no progress", "still no progress");
	await commands("start", "project");
	await client.take("task-state", (frame) => frame.board.run?.reason.includes("连续三轮"));
	assert.equal(calls.length, at(44));
	script.push("hold");
	await commands("start", "project");
	await wait(() => calls.length === at(45));
	assert.equal((await commands("pause", "project")).run.state, "paused");
	await sleep(200);
	assert.equal(calls.length, at(45));
	script.push("hold");
	await commands("start", "project");
	await wait(() => calls.length === at(46));
	// Closing the mode pauses the loop and refuses new runs without a model call.
	const closed = await setMode(false);
	assert.equal(closed.run?.state, "paused");
	assert.match(closed.run.reason, /任务模式/);
	const refused = await (async () => {
		const requestId = `refused-start-${++edits}`;
		const { board } = await queuedSnapshot(client);
		client.send({ type: "task-edit", sessionFile: file, requestId, revision: board.revision, edit: { list: "project", change: { kind: "start" } } });
		return client.take("task-result", (frame) => frame.requestId === requestId);
	})();
	assert.match(refused.error, /任务模式/);
	assert.equal(calls.length, at(46));
	assert.equal((await setMode(true)).mode, "on");
	assert.equal((await commands("cancel", "project")).run.state, "cancelled");
	// End the still-streaming probe request so no generation record outlives this check.
	client.send({ type: "abort" });
	await client.take("event", (frame) => frame.event.type === "agent_settled");
	await sleep(200);
	assert.equal(calls.length, at(46));
	await crash();
	assert.equal((await reopen()).board.run.state, "cancelled");
	assert.equal(calls.length, at(46));
	script.push("new goal only");
	prompt("change goal, answer only");
	await settled();
	assert.equal(calls.length, at(47));
	console.log(
		"PASS output limit, five continuations, blocked item, results, bounded stall, pause, resume and cancel across crash",
	);
	client.send({ type: "permission-mode", mode: "allow" });
	await client.take("permission-mode", (frame) => frame.mode === "allow");
	script.push({ action: "mobile.restart", input: {} });
	prompt("Request another update");
	const denied = await client.take("ui-confirm");
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: denied.id, value: false });
	await settled();
	assert.equal(calls.length, at(48));
	assert.equal(output.split("Updated worker").length, 2);
	console.log("PASS host update still requires one-shot approval in allow mode");
	script.push({ action: "mobile.status", input: {} }, "status read");
	prompt("Show recovery status");
	await settled();
	assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /snapshot/);
	const prior = healthy();
	script.push({ action: "mobile.validate", input: {} }, "verified only");
	prompt("Validate without switch");
	await wait(() => fs.readdirSync(versions).filter((name) => name.startsWith("build-")).length === 3);
	svc.kill("SIGUSR2");
	await settled();
	assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /build-/);
	assert.deepEqual(healthy(), prior);
	assert.equal(client.ws.readyState, WebSocket.OPEN);
	assert.equal(calls.length, at(52));
	console.log("PASS supervisor status, validation without switch, concurrent update rejection");
	script.push({ action: "mobile.restart", input: {} });
	prompt("Cancel while permission is pending");
	const cancelled = await client.take("ui-confirm");
	client.send({ type: "abort" });
	await settled();
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: cancelled.id, value: true });
	await client.take("error", (frame) => frame.message.includes("对话框不存在"));
	assert.deepEqual(healthy(), prior);
	assert.equal(calls.length, at(53));
	console.log("PASS cancelled update does not accept late approval");

	const askLater = (question) => ({ action: "question.ask", input: { question, delivery: "background" } });
	script.push(askLater("First decision"), askLater("Second decision"), "Independent work");
	prompt("Collect decisions later");
	const pending = (await client.take("questions-state", (m) => m.questions.length === 2)).questions;
	const callsBeforeViewing = calls.length;
	await settled();
	assert.equal(calls.length, at(56));
	const target = { type: "question-open", sessionFile: file, id: pending[1].id };
	client.send({ ...target, sessionFile: "other" });
	await client.take("error", (m) => m.message.includes("不匹配"));
	client.send(target);
	const later = await client.take("ui-question");
	assert.equal(later.question, "Second decision");
	assert.equal(later.canDefer, true);
	const draft = { selectedOptions: [], customAnswer: "unfinished", text: "unfinished" };
	client.send({ type: "ui-question-answer", sessionFile: file, id: later.id, answer: { status: "deferred", draft } });
	const savedQuestions = await client.take("questions-state", (m) => m.questions[1]?.deferred);
	await crash();
	assert.deepEqual((await reopen()).questions, savedQuestions.questions);
	client.send(target);
	const restored = await client.take("ui-question");
	assert.equal(restored.questionId, later.questionId);
	assert.deepEqual(restored.draft, draft);
	const secondPhone = await connect("observer");
	secondPhone.send({ type: "open", cwd: job, sessionFile: file, requestId: "second" });
	assert.deepEqual((await secondPhone.take("hello")).questions, savedQuestions.questions);
	assert.equal((await secondPhone.take("ui-question")).id, restored.id);
	// Viewing, deferring, crashing and reconnecting must not wake the model: compare with the count
	// taken before any of it, not with a total that shifts with the fixture's earlier phases.
	assert.equal(calls.length, callsBeforeViewing, "view, defer, crash and reconnect must not wake the model");
	script.push("Noted");
	answer(restored.id);
	await secondPhone.take("ui-dismiss", (m) => m.id === restored.id);
	assert.deepEqual((await secondPhone.take("questions-state")).questions, [pending[0]]);
	secondPhone.send(target);
	await secondPhone.take("error", (m) => m.message.includes("已处理"));
	answer(restored.id);
	await client.take("error", (m) => m.message.includes("对话框不存在"));
	await settled();
	assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /Second decision/);
	assert.equal(calls.length, at(57));
	assert.deepEqual((await queuedSnapshot(client)).questions, [pending[0]]);
	console.log("PASS background questions: stable selection, deferred draft, crash, two devices, one notice");

	// A question left open in another session no longer blocks an update; question-handoff-test.mjs
	// owns that scenario end to end, so this suite keeps its other handoff checks independent.
	baseline.calls = calls.length + 2;
	baseline.floor = 65;

	// One stream is waiting for headers and the other has emitted text. Neither reaches a normal tool boundary.
	const long = await connect();
	long.send({ type: "new-session", cwd: job, requestId: "partial" });
	const longFile = (await long.take("hello")).state.sessionFile;
	const slow = await connect();
	slow.send({ type: "new-session", cwd: job, requestId: "no-headers" });
	const slowFile = (await slow.take("hello")).state.sessionFile;
	script.push("partial reply", "hold");
	long.send({ type: "prompt", text: "write the long reply" });
	await long.take("event", m => m.sessionFile === longFile && m.event.assistantMessageEvent?.type === "text_delta");
	long.send({ type: "prompt", text: "steer on resume", queue: "steer" });
	await queued(long, 1);
	long.ws.close();
	slow.send({ type: "prompt", text: "waiting for headers" });
	await wait(() => calls.length >= at(65));
	assert.equal(calls.length, at(65), `call count ${calls.length} vs ${at(65)}`);
	slow.ws.close();
	const laterSwitches = output.split("Updated worker").length;
	script.push({ action: "mobile.restart", input: {} }, "continued", "continued", "continued");
	prompt("Reload while streams are live");
	const approveStreams = await client.take("ui-confirm");
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: approveStreams.id, value: true });
	await client.take("ui-notify", m => m.message.includes("正在等待安全交接"));
	const startSwitch = Date.now();
	await wait(() => output.split("Updated worker").length > laterSwitches || output.includes("等待安全交接超过"));
	assert.match(output, /Updated worker \d+ resumed 3/);
	await wait(() => calls.length === at(69));
	const elapsed = Date.now() - startSwitch;
	assert.deepEqual(calls.slice(-3).map(call => call.model).sort(), ["custom", "work", "work"]);
	const continued = calls.slice(-3).map(request => JSON.stringify(request.messages));
	assert.equal(continued.filter(text => text.includes("暂停了模型生成")).length, 2);
	const partial = continued.find(text => text.includes("write the long reply"));
	assert.match(partial, /Partial progress before maintenance/);
	assert.match(partial, /steer on resume/);
	assert.equal(continued.filter(text => text.includes("waiting for headers")).length, 1);
	await sleep(250);
	const checkLong = await connect();
	checkLong.send({ type: "open", cwd: job, sessionFile: longFile, requestId: "after-switch" });
	const finished = await checkLong.take("hello");
	assert.equal(finished.history.filter(item => item.kind === "user" && item.text === "steer on resume").length, 1);
	assert.equal(finished.history.filter(item => item.customType === "mobile-update").length, 1);
	assert.equal(finished.history.filter(item => item.customType === "mobile-update-context").length, 0);
	assert.equal(JSON.stringify(finished.history).split("Partial progress before maintenance").length, 2);
	assert.ok(finished.history.some(item => item.kind === "assistant" && item.stopReason === "aborted" &&
		item.parts.some(part => part.text === "Partial progress before maintenance")) ||
		finished.history.some(item => item.kind === "system" && item.text.includes("Partial progress before maintenance")));
	assert.equal(finished.history.at(-1).parts[0].text, "continued");
	assert.equal(calls.length, at(69));
	const currentReleases = healthy();
	console.log(`PASS offline partial reply, pre-header request and queued steer resumed once (${elapsed} ms from drain)`);

	// Force a post-restore rejection. The original worker must resume the interrupted stream,
	// but not a stream the user explicitly stopped during the same drain.
	await reopen();
	const stopPhone = await connect();
	stopPhone.send({ type: "open", cwd: job, sessionFile: slowFile, requestId: "manual-stop" });
	assert.equal((await stopPhone.take("hello")).state.sessionFile, slowFile);
	script.push("partial tool", "partial reply");
	stopPhone.send({ type: "prompt", text: "do not wake this one" });
	await stopPhone.take("event", m => m.sessionFile === slowFile && m.event.assistantMessageEvent?.type === "toolcall_delta");
	checkLong.send({ type: "prompt", text: "stay on the old worker" });
	await checkLong.take("event", m => m.sessionFile === longFile && m.event.assistantMessageEvent?.type === "text_delta");
	checkLong.send({ type: "prompt", text: "queued before rejection", queue: "steer" });
	await queued(checkLong, 1);
	script.push({ action: "mobile.restart", input: {} }, "original worker", "original worker");
	prompt("Reject candidate after restore");
	const approvalAgain = await client.take("ui-confirm");
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: approvalAgain.id, value: true });
	await client.take("ui-notify", m => m.message.includes("正在等待安全交接"));
	// A partially formed call must not be interrupted by maintenance, nor may it be executed.
	await sleep(900);
	assert.equal((await queuedSnapshot(stopPhone)).state.streaming, true);
	assert.equal((await queuedSnapshot(checkLong)).state.streaming, true);
	stopPhone.send({ type: "abort" });
	fs.appendFileSync(requirements, "\n");
	await stopPhone.take("event", m => m.sessionFile === slowFile && m.event.type === "agent_settled" && m.event.aborted);
	await client.take("ui-notify", m => m.message.includes("验证期间源码变化"));
	await checkLong.take("event", m => m.sessionFile === longFile && m.event.type === "agent_settled" && !m.event.aborted);
	assert.deepEqual(healthy(), currentReleases);
	assert.equal(client.ws.readyState, WebSocket.OPEN);
	assert.equal(calls.length, at(74));
	const fallbackRuns = calls.slice(-2).map(call => JSON.stringify(call.messages));
	assert.ok(fallbackRuns.some(text => text.includes("stay on the old worker") && text.includes("queued before rejection")));
	assert.ok(fallbackRuns.some(text => text.includes("原进程仍在运行")));
	assert.ok(fallbackRuns.every(text => !text.includes("do not wake this one")));
	const stopped = await queuedSnapshot(stopPhone);
	assert.equal(stopped.state.streaming, false);
	assert.equal(stopped.history.some(item => item.kind === "toolResult"), false);
	assert.equal(stopped.history.filter(item => item.customType === "mobile-update").length, 1);
	assert.equal((await queuedSnapshot(checkLong)).queue.steering.length, 0);
	console.log("PASS post-restore rejection, original worker resumes queued stream, explicit stop wins");

	// Leave two streams offline, a partial tool, a changed history and a manually stopped stream.
	// Probing a candidate must not claim the other worker's records, even with no phones attached.
	async function liveStream(label, step) {
		const phone = await connect();
		phone.send({ type: "new-session", cwd: job, requestId: label });
		const key = (await phone.take("hello")).state.sessionFile;
		const index = calls.length;
		script.push(step);
		phone.send({ type: "prompt", text: label });
		await wait(() => calls.length === index + 1);
		if (step !== "hold") {
			const delta = step === "partial reply" ? "text_delta" : "toolcall_delta";
			await phone.take("event", frame => frame.sessionFile === key && frame.event.assistantMessageEvent?.type === delta);
		}
		phone.ws.close();
		return key;
	}
	const bodyFile = await liveStream("offline crash body", "partial reply");
	const headerFile = await liveStream("offline crash headers", "hold");
	const unsafeFile = await liveStream("offline partial tool", "partial tool");
	const changedFile = await liveStream("externally advanced conversation", "hold");
	const log = key => fs.readFileSync(key, "utf8").trim().split("\n").map(line => JSON.parse(line));
	fs.appendFileSync(changedFile, JSON.stringify({ type: "custom", id: "new-leaf", parentId: log(changedFile).at(-1).id,
		timestamp: new Date().toISOString(), customType: "external-edit", data: {} }) + "\n");
	const directory = path.join(home, ".pi-mobile/generations");
	const scope = path.join(directory, fs.readdirSync(directory)[0]);
	const records = () => fs.readdirSync(scope).filter(name => name.endsWith(".jsonl"));
	const savedStreams = records();
	assert.equal(savedStreams.length, 3);
	for (const record of savedStreams) assert.equal(fs.statSync(path.join(scope, record)).mode & 0o777, 0o600);
	const savedRecord = path.join(scope, savedStreams.find(name => fs.readFileSync(path.join(scope, name), "utf8").includes(bodyFile)));
	const staleRecord = fs.readFileSync(savedRecord);
	assert.match(staleRecord.toString(), /Partial progress before maintenance/);
	assert.doesNotMatch(staleRecord.toString(), /offline crash body/);
	script.push({ action: "mobile.validate", input: {} }, "verified crash candidate");
	prompt("Validation must not resume any conversation");
	await wait(() => calls.length === at(80) && records().length === 3 && log(file).at(-1).message?.content?.[0]?.text === "verified crash candidate");
	assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /build-/);
	assert.deepEqual(records(), savedStreams);
	assert.deepEqual(fs.readFileSync(savedRecord), staleRecord);
	const brokenRecord = path.join(scope, `${"0".repeat(64)}.jsonl`);
	fs.writeFileSync(brokenRecord, '{"version":1,', { mode: 0o600 });
	// Re-anchor the call ladder on the two recovery turns this crash must produce.
	baseline.calls = calls.length + 2;
	baseline.floor = 82;
	script.push("after crash", "after crash");
	await crash();
	await wait(() => calls.length >= at(82) && [bodyFile, headerFile].every(key => log(key).at(-1).message?.stopReason === "stop"));
	assert.equal(calls.length, at(82));
	const recovered = calls.slice(-2).map(call => JSON.stringify(call.messages));
	assert.equal(recovered.filter(text => text.includes("后端意外退出时模型仍在生成")).length, 2);
	assert.equal(recovered.filter(text => text.includes("offline crash body") && text.includes("Partial progress before maintenance")).length, 1);
	assert.equal(recovered.filter(text => text.includes("offline crash headers")).length, 1);
	assert.ok(recovered.every(text => !text.includes("externally advanced") && !text.includes("offline partial tool")));
	assert.equal(log(unsafeFile).some(item => item.message?.role === "toolResult"), false);
	assert.equal(log(changedFile).at(-1).id, "new-leaf");
	await wait(() => records().length === 0);
	const held = () => fs.readdirSync(scope).filter(name => name.endsWith(".held"));
	assert.equal(held().length, 2, "one damaged record and one changed history must be isolated");
	assert.ok(held().some(name => name.startsWith(path.basename(brokenRecord))));
	const inspecting = await connect();
	inspecting.send({ type: "open", cwd: job, sessionFile: bodyFile, requestId: "inspect" });
	const recoveredHistory = (await inspecting.take("hello")).history;
	assert.equal(JSON.stringify(recoveredHistory).split("Partial progress before maintenance").length, 2);
	assert.equal(recoveredHistory.filter(item => item.customType === "mobile-update").length, 1);
	assert.equal(recoveredHistory.at(-1).parts[0].text, "after crash");
	await reopen();
	const secondFile = await liveStream("eligible on second crash", "hold");
	fs.writeFileSync(savedRecord, staleRecord, { mode: 0o600 });
	script.push("second recovery");
	await crash();
	await wait(() => log(secondFile).at(-1).message?.content?.[0]?.text === "second recovery");
	await reopen();
	assert.equal(held().length, 3);
	assert.equal(records().length, 0);
	assert.equal(calls.length, at(84));
	assert.match(JSON.stringify(calls.at(-1).messages), /eligible on second crash/);
	assert.equal(log(bodyFile).filter(item => item.customType === "mobile-update").length, 1);
	console.log("PASS probe cannot claim generation records, offline crash recovery, tool and branch exclusions, damaged and stale records on repeated crash");

	// The original shell must outlive both an update and a worker crash. The PID file doubles
	// as a side-effect counter: starting a replacement command would append another line.
	const terminalPhone = async () => {
		const phone = await connect();
		phone.send({ type: "open", cwd: job, sessionFile: bodyFile, requestId: "terminal" });
		await phone.take("hello");
		return phone;
	};
	const shellPhone = await terminalPhone();
	const marker = path.join(job, "shell-pids");
	const ready = path.join(job, "release-command");
	shellPhone.send({ type: "terminal-start", name: "persistent", description: "integration",
		command: `export SAVED_VALUE=alive; echo $$ >> shell-pids; echo start:$$; read -r reply; while [ ! -e release-command ]; do sleep 0.1; done; echo end:$$:$reply:$SAVED_VALUE; (exit 7)` });
	const started = await shellPhone.take("terminal-start-result");
	assert.ok(started.ok, started.error);
	const terminalId = started.id;
	const flags = path.join(home, ".pi-mobile/terminals");
	const flag = path.join(flags, fs.readdirSync(flags)[0]);
	assert.equal(fs.statSync(flag).mode & 0o777, 0o600);
	assert.equal(fs.statSync(flag).size, 0);
	await wait(() => fs.existsSync(marker));
	const shellPid = fs.readFileSync(marker, "utf8").trim();
	assert.match(shellPid, /^\d+$/);
	client.send({ type: "terminal-view", id: terminalId });
	await client.take("error", m => m.message.includes("Unknown terminal"));
	const beforeSwitch = healthy()[0];
	script.push({ action: "mobile.restart", input: {} }, "updated with PTY");
	prompt("Update without closing the other session's PTY");
	const allowShellUpdate = await client.take("ui-confirm");
	client.send({ type: "ui-confirm-answer", sessionFile: file, id: allowShellUpdate.id, value: true });
	await wait(() => healthy()[0] !== beforeSwitch && calls.length === at(86));
	await reopen();
	const resumedShell = await terminalPhone();
	resumedShell.send({ type: "terminals" });
	const snapshotShell = await resumedShell.take("terminals", m => m.terminals[0]?.id === terminalId);
	assert.equal(snapshotShell.terminals[0].commandState, "running");
	resumedShell.send({ type: "terminal-subscribe", id: terminalId });
	const preview = await resumedShell.take("terminal-data", m => m.id === terminalId && m.reset);
	assert.ok(preview.text.includes(`start:${shellPid}`));
	resumedShell.send({ type: "terminal-input", id: terminalId, data: "interactive\r" });
	await resumedShell.take("terminal-data", m => m.text.includes("interactive"));
	resumedShell.ws.close();
	await wait(() => log(file).at(-1).message?.content?.[0]?.text === "updated with PTY");
	script.push("shell finished");
	await crash();
	fs.writeFileSync(ready, "go");
	await wait(() => log(bodyFile).at(-1).message?.content?.[0]?.text === "shell finished");
	const receipts = () => log(bodyFile).filter(item => item.customType === "terminal-command-finished");
	assert.equal(receipts().length, 1);
	assert.ok(receipts()[0].content.includes(`end:${shellPid}:interactive:alive`));
	assert.match(receipts()[0].content, /exit 7/);
	assert.equal(receipts()[0].details.length, 1);
	assert.equal(calls.length, at(87));
	await reopen();
	await crash();
	await reopen();
	const finalShell = await terminalPhone();
	finalShell.send({ type: "terminal-view", id: terminalId });
	const resultShell = await finalShell.take("terminal-output");
	assert.equal(resultShell.commandState, "finished");
	assert.equal(resultShell.exitCode, 7);
	assert.ok(resultShell.output.includes(`end:${shellPid}:interactive:alive`));
	assert.equal(fs.readFileSync(marker, "utf8"), `${shellPid}\n`);
	finalShell.send({ type: "terminal-close", id: terminalId });
	assert.ok((await finalShell.take("terminal-result")).ok);
	await wait(() => !fs.existsSync(flag));
	assert.equal(receipts().length, 1);
	assert.equal(calls.length, at(87));
	console.log("PASS original PTY across update and repeated worker crashes, interactive input, offline notification once, session isolation");

	// A whole guardian replacement cannot reconnect the PTY. Preserve a warning, not the input.
	finalShell.send({ type: "terminal-start", name: "lost", description: "guardian loss",
		command: "echo once >> unknown-count; read -r never" });
	assert.ok((await finalShell.take("terminal-start-result")).ok);
	const counter = path.join(job, "unknown-count");
	await wait(() => fs.existsSync(counter) && fs.existsSync(flag));
	const finalReleases = healthy();
	const rollbackVersion = finalReleases[0];

	const cold = async () => {
		svc.kill();
		await once(svc, "exit");
		output = "";
		svc = launch();
		const [, port] = await wait(() => output.match(/Listening (\d+)/));
		return `http://127.0.0.1:${port}`;
	};
	fs.writeFileSync(entry, "this ! is invalid syntax");
	fs.writeFileSync(path.join(scratch, "server/supervisor.mjs"), "also ! broken");
	const fallback = await cold();
	await wait(() => output.includes("Ready "));
	assert.ok(output.includes(`from snapshot ${rollbackVersion}`));
	assert.equal((await fetch(`${fallback}/app.js`)).status, 200);
	assert.equal(fs.readFileSync(entry, "utf8"), "this ! is invalid syntax");
	const afterLoss = await connect("operator", fallback);
	afterLoss.send({ type: "open", cwd: job, sessionFile: bodyFile });
	await afterLoss.take("hello");
	await afterLoss.take("error", m => m.sessionFile === bodyFile && m.message.includes("命令结果未知"));
	afterLoss.send({ type: "terminals" });
	assert.deepEqual((await afterLoss.take("terminals")).terminals, []);
	assert.equal(fs.readFileSync(counter, "utf8"), "once\n");
	assert.equal(receipts().length, 1);
	assert.equal(calls.length, at(87));
	console.log("PASS guardian loss warns on reopen without replay or fabricated completion");
	console.log("PASS damaged workspace cold-start rollback without overwriting source or calling provider");

	// Simulate losing both known releases; recovery must not depend on React or Pi.
	for (const id of finalReleases) fs.renameSync(path.join(versions, id), path.join(versions, `${id}.bak`));
	const outage = await cold();
	const headers = { Authorization: `Bearer ${token}` };
	await wait(() => output.includes("隔离验证失败"));
	const homePage = await fetch(`${outage}/`);
	assert.equal(homePage.status, 503);
	assert.match(await homePage.text(), /服务恢复/);
	assert.equal((await fetch(`${outage}/_recovery/status`)).status, 401);
	assert.equal((await fetch(`${outage}/_recovery/retry`, { method: "POST" })).status, 401);
	// While boot probes the missing releases, a rollback POST is a status-only response.
	let report = await (await fetch(`${outage}/_recovery/status`, { headers })).json();
	for (let attempt = 0; report.busy && attempt < 200; attempt++) {
		await sleep(50);
		report = await (await fetch(`${outage}/_recovery/status`, { headers })).json();
	}
	assert.equal(report.busy, false);
	assert.ok(report.log.some((row) => row.includes("隔离验证失败")));
	assert.ok(!report.log.some((row) => row.includes(home) || row.includes(token)));
	for (const id of finalReleases) fs.renameSync(path.join(versions, `${id}.bak`), path.join(versions, id));
	const result = await fetch(`${outage}/_recovery/rollback`, { method: "POST", headers });
	assert.equal(result.status, 200);
	await wait(() => output.includes("Recovered worker"));
	assert.equal((await fetch(`${outage}/app.js`)).status, 200);
	assert.equal(calls.length, at(87));
	console.log("PASS same-port authenticated recovery even when both snapshots and worker source are unavailable");
} finally {
	for (const ws of sockets) ws.terminate();
	if (svc.exitCode === null && !svc.signalCode) {
		svc.kill();
		await once(svc, "exit");
	}
	responder.close();
	fs.rmSync(scratch, { recursive: true, force: true });
}
