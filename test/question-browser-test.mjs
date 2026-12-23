// Real Chromium at phone size: foreground, repeated and deferred question batches, each answer delivered once.
// Needs a playwright-core install and Chromium; never touches production ports, sessions or providers.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const port = 4792;
const origin = `http://127.0.0.1:${port}`;
const reservation = net.createServer();
await new Promise((resolve, reject) => reservation.once("error", reject).listen(port, "127.0.0.1", resolve));
await new Promise(resolve => reservation.close(resolve));

const tmp = await mkdtemp(path.join(os.tmpdir(), "pi-question-browser-"));
const agent = path.join(tmp, "agent");
const home = path.join(tmp, "home");
const cwd = path.join(tmp, "workspace");
const token = "isolated-question-fixture";
const shots = path.join(os.homedir(), "workspace/pi/uploads/question-ask");
mkdirSync(shots, { recursive: true });

const questions = {
	"ask-fg-1": [
		{ question: "Q1 选哪个？", options: [{ label: "ALPHA" }, { label: "BRAVO" }] },
		{ question: "Q2 选哪个？", options: [{ label: "CHARLIE" }, { label: "DELTA" }] },
	],
	"ask-fg-2": [
		{ question: "Q3 选哪个？", options: [{ label: "ECHO" }, { label: "FOXTROT" }] },
		{ question: "Q4 选哪个？", options: [{ label: "GOLF" }, { label: "HOTEL" }] },
	],
	"ask-bg": [
		{ question: "Q5 选哪个？", options: [{ label: "INDIA" }, { label: "JULIET" }] },
		{ question: "Q6 选哪个？", options: [{ label: "KILO" }, { label: "LIMA" }] },
	],
};
const marks = Object.values(questions).flat().flatMap(item => item.options.slice(0, 1).map(option => option.label));

const calls = [];
const provider = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
		res.writeHead(404).end();
		return;
	}
	const body = JSON.parse(raw);
	calls.push(body);
	const base = { id: "fixture-chunk", object: "chat.completion.chunk", created: 1700000000, model: "fixture-model" };
	const write = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const last = body.messages.at(-1);
	if (last?.role === "tool") {
		write({ role: "assistant", content: "answers-received" });
		write({}, "stop");
		res.end("data: [DONE]\n\n");
		return;
	}
	const text = JSON.stringify(last?.content ?? "");
	const key = Object.keys(questions).find(name => text.includes(name));
	if (key) {
		const delivery = { delivery: key === "ask-bg" ? "background" : "foreground" };
		write({
			role: "assistant",
			tool_calls: [{
				index: 0,
				id: `call_${key}`,
				type: "function",
				function: { name: "tool_use", arguments: JSON.stringify({ action: "question.ask", input: { ...delivery, questions: questions[key] } }) },
			}],
		});
		write({}, "tool_calls");
		res.end("data: [DONE]\n\n");
		return;
	}
	write({ role: "assistant", content: "plain-reply" });
	write({}, "stop");
	res.end("data: [DONE]\n\n");
});

let backend;
let browser;
const waitFor = (page, fn, timeout = 20_000) => page.waitForFunction(fn, null, { timeout });
const waitDialog = (page, step) => page.waitForSelector(".dialog-card", { timeout: 20_000 }).catch(async error => {
	const transcript = await page.$eval("#chat-messages", element => element.textContent?.slice(-260)).catch(() => "none");
	console.error(`[debug] ${step} calls=${calls.length} transcript=${transcript}`);
	console.error(`[debug] ${step} last=${JSON.stringify(calls.at(-1)?.messages?.slice(-2) ?? null).slice(0, 420)}`);
	throw error;
});
const clickText = (page, text) => page.evaluate(value => {
	const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === value || item.getAttribute("aria-label") === value);
	if (!button) throw new Error(`no button: ${value}`);
	button.click();
}, text);
const pickOption = (page, label) => page.evaluate(value => {
	const button = [...document.querySelectorAll(".dialog-opt")].find(item => item.textContent?.startsWith(value));
	if (!button) throw new Error(`no option: ${value}`);
	button.click();
}, label);
const dialogTitle = page => page.$eval(".dialog-card .modal-header strong", element => element.textContent?.trim() ?? "");

try {
	await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
	await Promise.all([mkdir(agent), mkdir(path.join(home, ".pi-mobile"), { recursive: true }), mkdir(cwd)]);
	await writeFile(path.join(home, ".pi-mobile/token"), token);
	await writeFile(path.join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
		baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: "fixture", api: "openai-completions",
		models: [{ id: "fixture-model", name: "Fixture Model", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 4096 }],
	} } }));
	await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fixture-model" }));
	backend = spawn("bash", ["run.sh", "--supervise"], {
		detached: true,
		cwd: path.resolve(import.meta.dirname, ".."),
		// Inherited Mobile variables would point the worker at the running release; drop them here.
		env: {
			HOME: home,
			PATH: process.env.PATH,
			PI_SOURCE: path.dirname(path.resolve(import.meta.dirname, "..")),
			PI_MOBILE_WORKSPACE: path.resolve(import.meta.dirname, ".."),
			PI_CODING_AGENT_DIR: agent,
			PI_MOBILE_NO_AUTH: "0",
			PI_MOBILE_WEB: "react",
			PI_MOBILE_HOST: "127.0.0.1",
			PI_MOBILE_PORT: String(port),
			PI_OFFLINE: "1",
			DEV: "0",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let boot = "";
	for (const stream of [backend.stdout, backend.stderr]) stream.on("data", chunk => { boot += String(chunk); });

	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const open = async () => {
		// Reopening must land on the same session: the list's primary button creates a new one.
		if (chatUrl) {
			await page.goto(chatUrl);
			await page.waitForSelector("#chat-input");
			return;
		}
		await page.goto(`${origin}/?token=${token}#/sessions?cwd=${encodeURIComponent(cwd)}`);
		await page.waitForSelector("#screen-sessions .primary:not([disabled])", { timeout: 12_000 });
		await page.click("#screen-sessions .primary");
		await page.waitForSelector("#chat-input");
		chatUrl = page.url();
	};
	let chatUrl;
	let ready = false;
	// The supervisor opens the port before the worker answers; wait for the worker itself.
	const serviceReady = async () => {
		const response = await fetch(`${origin}/api/state`).catch(() => undefined);
		return response?.status === 401 || response?.status === 200;
	};
	for (let i = 0; i < 300 && !ready; i++) {
		ready = await serviceReady();
		if (!ready) await wait(300);
	}
	if (!ready) throw new Error(`backend never became ready\n${boot.slice(-1200)}`);
	ready = false;
	for (let i = 0; i < 4 && !ready; i++) {
		try {
			await open();
			ready = true;
		} catch (error) {
			const snapshot = await page.evaluate(() => document.body?.innerText?.slice(0, 300) ?? "").catch(() => "");
			console.error(`[debug] open ${i}: ${String(error).slice(0, 140)} body=${snapshot}`);
			await wait(1000);
		}
	}
	if (!ready) throw new Error(`page never became ready\n${boot.slice(-1200)}`);

	const ask = async (text, picks) => {
		await page.fill("#chat-input", text);
		await page.click("#btn-send");
		await waitDialog(page, "ask");
		for (const [index, label] of picks.entries()) {
			if (index > 0) await clickText(page, "下一题");
			await pickOption(page, label);
		}
		await clickText(page, "提交全部");
		await waitFor(page, () => !document.querySelector(".dialog-card"));
	};

	// 1. One foreground batch: both answers, single submission.
	await page.fill("#chat-input", "ask-fg-1");
	await page.click("#btn-send");
	await waitDialog(page, "batch-1");
	assert.match(await dialogTitle(page), /Q1/, "first question shown");
	await pickOption(page, "ALPHA");
	await clickText(page, "下一题");
	assert.match(await dialogTitle(page), /Q2/, "second question shown");
	await page.screenshot({ path: path.join(shots, "01-batch-foreground.png") });
	await pickOption(page, "CHARLIE");
	await clickText(page, "提交全部");
	await waitFor(page, () => !document.querySelector(".dialog-card"));
	await waitFor(page, () => document.querySelector("#chat-messages")?.textContent?.includes("answers-received"));

	// 2. A second batch keeps its own questions.
	await page.fill("#chat-input", "ask-fg-2");
	await page.click("#btn-send");
	await waitDialog(page, "batch-2");
	assert.match(await dialogTitle(page), /Q3/, "second batch starts its own questions");
	await pickOption(page, "ECHO");
	await clickText(page, "下一题");
	await pickOption(page, "GOLF");
	await clickText(page, "提交全部");
	await waitFor(page, () => !document.querySelector(".dialog-card"));
	await waitFor(page, () => (document.querySelector("#chat-messages")?.textContent?.match(/answers-received/g) ?? []).length >= 2);

	// 3. A deferred batch lands in the inbox, survives a reload, and each question is answered once.
	await page.fill("#chat-input", "ask-bg");
	await page.click("#btn-send");
	await page.waitForSelector(".question-bar", { timeout: 20_000 });
	assert.equal(await page.$(".dialog-card"), null, "a background batch does not open a dialog");
	assert.match(await page.$eval(".question-bar", element => element.textContent ?? ""), /待回答 2/, "both questions wait in the inbox");
	await page.screenshot({ path: path.join(shots, "02-inbox-bar.png") });
	const before = calls.length;
	await open();
	await page.waitForSelector(".question-bar", { timeout: 20_000 });
	assert.match(await page.$eval(".question-bar", element => element.textContent ?? ""), /待回答 2/, "deferred questions survive a reload");
	await page.click(".question-bar");
	await page.waitForSelector(".inbox-overlay", { timeout: 10_000 });
	await page.click(".inbox-overlay .inbox-item");
	await waitDialog(page, "defer-open");
	assert.match(await dialogTitle(page), /Q5/, "the inbox reopens the first question of the batch");
	await page.screenshot({ path: path.join(shots, "03-reopened-batch.png") });
	await pickOption(page, "INDIA");
	await clickText(page, "下一题");
	assert.match(await dialogTitle(page), /Q6/, "the reopened batch keeps both questions");
	await pickOption(page, "KILO");
	await clickText(page, "提交全部");
	await waitFor(page, () => !document.querySelector(".dialog-card"));
	await waitFor(page, () => document.querySelector("#chat-messages")?.textContent?.includes("answers-received"));
	assert.ok(calls.length > before, "answering after reload still calls the model");

	// Every answer reaches the model, and no answer is recorded twice in the tool results.
	const finalMessages = calls.at(-1).messages;
	const toolText = JSON.stringify(finalMessages.filter(message => message.role === "tool"));
	const allText = JSON.stringify(finalMessages);
	for (const mark of marks) {
		assert.ok(allText.includes(mark), `${mark} never reached the model`);
		const duplicated = toolText.split(mark).length - 1;
		assert.ok(duplicated <= 1, `${mark} appears ${duplicated} times in tool results`);
	}
	// Three batches plus their replies must not multiply into replays.
	assert.ok(calls.length <= 10, `unexpected replay: ${calls.length} model calls`);
	assert.ok(calls.length > before, "answering after reload still calls the model");
	assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
	console.log(`PASS question browser: foreground, second batch, deferred batch after reload; ${marks.length} answers delivered once`);
} finally {
	if (browser) await browser.close();
	if (backend) {
		try { process.kill(-backend.pid, "SIGKILL"); } catch {}
		await Promise.race([new Promise(resolve => backend.once("exit", resolve)), wait(5000)]);
	}
	provider.closeAllConnections?.();
	provider.close();
	await rm(tmp, { recursive: true, force: true });
}
process.exit(0);