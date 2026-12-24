// /api/apps/feedback：鉴权、读列表、开关、采纳/忽略/重开/删除与修订号冲突。
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-tool-feedback-api-"));
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "tool-feedback");

const { appResponse } = await import("../server/apps.mts");
const { submitToolFeedback } = await import("../server/agent/tool-feedback-store.mts");

let mode: "anonymous" | "authenticated" = "anonymous";
const toggles: boolean[] = [];
const server = http.createServer(async (req, res) => {
	const result = await appResponse(req, new URL(req.url ?? "/", "http://localhost"), mode, path.join(root, "no-grant"),
		undefined, undefined, enabled => toggles.push(enabled));
	res.writeHead(result.code, { "Content-Type": "application/json" }).end(JSON.stringify(result.body));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api/apps/feedback`;
const post = (body: unknown) => fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

try {
	// 未鉴权不能读也不能改。
	assert.equal((await fetch(base)).status, 401);
	assert.equal((await post({ enabled: true })).status, 401);

	mode = "authenticated";
	const initial = await (await fetch(base)).json();
	assert.deepEqual(initial.items, []);
	assert.equal(initial.enabled, false, "默认关闭");

	// 开关：POST enabled → settings.json，GET 读到同样的状态。
	const on = await (await post({ enabled: true })).json();
	assert.equal(on.enabled, true);
	assert.equal((await (await fetch(base)).json()).enabled, true);

	// 模型写入走 store（tool_use 会调它），接口负责读与处理。
	const submitted = submitToolFeedback({ text: "grep 没有上下文行数参数", tool: "grep", kind: "missing-param" });
	const listed = await (await fetch(base)).json();
	assert.equal(listed.items.length, 1);
	assert.equal(listed.items[0].id, submitted.id);

	// 采纳 / 忽略 / 重开 / 删除。
	const accepted = await (await post({ action: "accept", id: submitted.id, revision: listed.revision })).json();
	assert.equal(accepted.items[0].status, "accepted");
	const ignored = await (await post({ action: "ignore", id: submitted.id, revision: accepted.revision })).json();
	assert.equal(ignored.items[0].status, "ignored");

	// 过期修订号被拒，不改状态。
	const stale = await post({ action: "accept", id: submitted.id, revision: accepted.revision });
	assert.equal(stale.status, 400);
	assert.match((await stale.json()).error, /反馈已变化/);
	assert.equal((await (await fetch(base)).json()).items[0].status, "ignored");

	const reopened = await (await post({ action: "reopen", id: submitted.id, revision: ignored.revision })).json();
	assert.equal(reopened.items[0].status, "open");

	const removed = await (await post({ action: "delete", id: submitted.id, revision: reopened.revision })).json();
	assert.equal(removed.items.length, 0);

	// 不认识的 action 与缺 id 给可读错误。
	assert.equal((await post({ action: "nope" })).status, 400);
	const missing = await post({ action: "accept", id: "no-such-id", revision: removed.revision });
	assert.equal(missing.status, 400);
	assert.match((await missing.json()).error, /找不到这条反馈/);

	// 关掉开关不影响已有记录。
	submitToolFeedback({ text: "第二条", tool: "read" });
	const off = await (await post({ enabled: false })).json();
	assert.equal(off.enabled, false);
	const afterOff = await (await fetch(base)).json();
	assert.equal(afterOff.items.length, 1);
	assert.equal(afterOff.enabled, false);
	// 开关变了就通知宿主（server.mts 用它让已打开的会话重建 tool_use）；处理单条反馈不触发。
	assert.deepEqual(toggles, [true, false]);
	console.log("PASS tool-feedback-api");
} finally {
	server.close();
	fs.rmSync(root, { recursive: true, force: true });
}
