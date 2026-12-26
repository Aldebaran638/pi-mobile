// Shared host browser: login persists across sessions (one profile), tabs are per-session,
// human takeover blocks every AI browser tool for that session only.
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pm-browser-"));
process.env.PI_MOBILE_BROWSER_PROFILE = profile;

const server = http.createServer((req, res) => {
	res.setHeader("content-type", "text/html; charset=utf-8");
	if (req.url === "/login") {
		res.end(`<title>login</title><body><h1>Login</h1>
			<script>if(localStorage.getItem('u'))document.write('<p>welcome '+localStorage.getItem('u')+'</p>')</script>
			<input id="name" placeholder="Name"><input id="pw" type="password">
			<button id="go">Sign in</button>
			<script>document.getElementById('go').onclick=()=>{const v=document.getElementById('name').value;localStorage.setItem('u',v);document.body.innerHTML='<p>welcome '+v+'</p>'};</script></body>`);
	} else {
		res.end(`<title>home</title><body><h1>Home</h1><script>document.write('<p>'+(localStorage.getItem('u')?'member':'anon')+'</p>')</script></body>`);
	}
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;

const { BrowserHost } = await import("../server/browser/browser.mts");
const host = new BrowserHost();
try {
	// Session A logs in.
	const a = await host.open("sess-a", `${base}/login`);
	let snap: any = await host.snapshot("sess-a");
	const nameRef = snap.elements.find((e: any) => e.label === "Name")?.ref;
	const pwRef = snap.elements.find((e: any) => e.type === "password")?.ref;
	assert.ok(nameRef, "name input ref");
	assert.ok(pwRef, "password input ref");
	assert.equal(snap.elements.find((e: any) => e.ref === pwRef).value, undefined, "password value never exposed");
	await host.fill("sess-a", nameRef, "alice");
	snap = await host.snapshot("sess-a");
	const goRef = snap.elements.find((e: any) => e.text === "Sign in")?.ref;
	snap = await host.click("sess-a", goRef);
	assert.match(String(snap.text), /welcome alice/);

	// Session B (another project/session) shares the login but not A's tabs.
	const b = await host.open("sess-b", `${base}/`);
	const snapB: any = await host.snapshot("sess-b");
	assert.match(String(snapB.text), /member/, "login shared across sessions on same host");
	assert.match(String(host.list("sess-b")[0]?.favicon ?? ""), /\/favicon\.ico$/, "tab carries the site favicon");
	assert.equal(host.list("sess-b").length, 1);
	assert.notEqual(host.list("sess-a")[0].id, b.id);
	await assert.rejects(() => host.snapshot("sess-b", a.id), /没有这个标签页/, "cannot touch other session's tab");

	// Takeover: AI blocked for A only, frames still flow, human input works.
	host.takeover("sess-a", "client-1");
	await assert.rejects(() => host.snapshot("sess-a"), /人工接管中/);
	await assert.rejects(() => host.screenshot("sess-a"), /人工接管中/);
	await assert.rejects(() => host.open("sess-a", `${base}/`), /人工接管中/);
	let frame: string | null = null;
	for (let i = 0; i < 10 && !frame; i++) { frame = await host.frame("sess-a"); if (!frame) await new Promise((r) => setTimeout(r, 200)); }
	assert.ok(frame, "human still receives frames during takeover");
	await host.humanInput("sess-a", "client-1", { kind: "text", text: "x" });
	await assert.rejects(() => host.humanInput("sess-a", "other", { kind: "text", text: "y" }), /未接管/);
	assert.ok(await host.snapshot("sess-b"), "other session unaffected by A's takeover");
	host.release("sess-a", "client-1");
	assert.ok(await host.snapshot("sess-a"), "AI resumes after release");

	// Profile persisted on disk in the dedicated dir (shared login survives restarts).
	assert.ok(fs.readdirSync(profile).length > 3, "dedicated profile persisted on disk");
	// Disallowed schemes refused.
	await assert.rejects(() => host.open("sess-a", "file:///etc/passwd"), /只允许/);
	console.log("PASS browser: shared login, per-session tabs, takeover mutex, password masking");
	// Adopt: a second host (next server run) reuses Chromium AND the saved tabs (survives restart).
	const host2 = new BrowserHost();
	const adopted = await host2.open("sess-c", `${base}/`);
	const snapC: any = await host2.snapshot("sess-c");
	assert.match(String(snapC.text), /member/, "adopted browser keeps the shared login");
	assert.equal(host2.list("sess-a").length, 1, "restart keeps session A tab");
	assert.equal(host2.list("sess-b").length, 1, "restart keeps session B tab");
	assert.match(String((await host2.snapshot("sess-a")).text), /welcome alice/, "restored tab keeps its page state");
	await host2.shutdown();
	await new Promise((r) => setTimeout(r, 700));
	// Chromium is gone; the next host respawns from the persisted tab state.
	const host3 = new BrowserHost();
	await host3.open("sess-d", `${base}/`);
	assert.equal(host3.list("sess-a").length, 1, "respawn restores session A tab");
	assert.equal(host3.list("sess-b").length, 1, "respawn restores session B tab");
	assert.match(String((await host3.snapshot("sess-a")).text), /welcome alice/, "respawned tab keeps the URL");
	await host3.shutdown();

	// Tool layer: actions dispatch through BrowserHost with captured session binding.
	const { browserActions } = await import("../server/browser/browser-tools.mts");
	const fake = new BrowserHost(true);
	const acts = new Map(browserActions("sess-tool", fake));
	const opened: any = await acts.get("browser.open")!.execute({ url: `${base}/login` }, undefined);
	assert.match(String(opened.content[0].text), /sess-tool|pageId/);
	const tabs: any = await acts.get("browser.tabs")!.execute({ action: "list" }, undefined);
	assert.equal(JSON.parse(tabs.content[0].text).length, 1);
	fake.takeover("sess-tool", "c1");
	await assert.rejects(() => acts.get("browser.snapshot")!.execute({}, undefined), /人工接管中/);
	const containerChat = fs.readFileSync(new URL("../server/containers/container-chat.mts", import.meta.url), "utf8");
	assert.doesNotMatch(containerChat, /browserActions/, "container sessions get no host browser tools");

} finally {
	await host.shutdown().catch(() => {});
	server.close();
	try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* adopted chromium may still flush */ }
}
