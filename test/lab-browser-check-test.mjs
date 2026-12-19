// Isolated browser check of a produced frontend artifact: serve the artifact's files on loopback (so
// the page is read from the artifact, never the host), load it in a fresh Chromium, measure overflow,
// run a functional interaction, and screenshot the result. The screenshot is saved through the
// delivery store, so the proof of a result is preserved like any delivery. A page that overflows and
// an interaction that fails are reported, not hidden.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { DeliveryStore } from "../server/delivery-store.mts";
import { runArtifactCheck } from "../server/lab-browser-check.mts";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const root = await mkdtemp(path.join(os.tmpdir(), "lab-artifact-"));
const deliveryRoot = path.join(root, "deliveries");
const store = new DeliveryStore(deliveryRoot);
try {
	// A passing artifact: a page with a counter button, no horizontal overflow at 390.
	const goodDir = path.join(root, "good");
	fs.mkdirSync(goodDir, { recursive: true });
	await writeFile(path.join(goodDir, "index.html"), `<!doctype html><html><body style="margin:0">
		<button id="inc">+1</button><span id="count">0</span>
		<script>let n=0;document.getElementById('inc').onclick=()=>{n++;document.getElementById('count').textContent=String(n);};</script>
	</body></html>`);
	const goodShot = path.join(root, "good.png");
	const good = await runArtifactCheck({
		artifactDir: goodDir, entry: "index.html", width: 390, screenshot: goodShot,
		chrome, playwrightPath,
		interaction: async (p) => {
			const page = /** @type {any} */ (p);
			await page.click("#inc");
			const text = await page.evaluate(() => document.getElementById("count").textContent);
			assert.equal(text, "1", "the counter increments when the button is clicked");
			return "counter incremented to 1";
		},
	});
	assert.ok(good.overflow <= 0, `the artifact fits the width (overflow ${good.overflow})`);
	assert.equal(good.interactionOk, true, "the functional interaction passed");
	assert.match(good.interaction, /counter incremented/);
	// The screenshot is a real PNG and is saved through the delivery store, so the evidence is preserved.
	const png = fs.readFileSync(goodShot);
	assert.ok(png.subarray(1, 4).toString("latin1") === "PNG", "the captured screenshot is a PNG");
	const saved = store.save(png, { messageId: "artifact-good", sessionFile: "lab", environment: "host", path: "good.png", kind: "image" });
	assert.ok(fs.existsSync(path.join(deliveryRoot, "blobs", saved.sha256.slice(0, 2), saved.sha256)), "the screenshot evidence is stored content-addressed");

	// An overflowing artifact: a fixed 1000px element at 390 overflows, and the check reports it.
	const wideDir = path.join(root, "wide");
	fs.mkdirSync(wideDir, { recursive: true });
	await writeFile(path.join(wideDir, "index.html"), `<!doctype html><html><body style="margin:0"><div style="width:1000px">wide</div></body></html>`);
	const wide = await runArtifactCheck({ artifactDir: wideDir, entry: "index.html", width: 390, chrome, playwrightPath, interaction: async () => "ok" });
	assert.ok(wide.overflow > 0, `the overflowing page is reported (overflow ${wide.overflow})`);
	assert.equal(wide.interactionOk, true, "the interaction still ran even though the page overflows");

	// A failing interaction: clicking a non-existent button throws, and the check reports it.
	const badDir = path.join(root, "bad");
	fs.mkdirSync(badDir, { recursive: true });
	await writeFile(path.join(badDir, "index.html"), `<!doctype html><html><body>no button here</body></html>`);
	const bad = await runArtifactCheck({ artifactDir: badDir, entry: "index.html", width: 390, chrome, playwrightPath, interaction: async (p) => {
		const page = /** @type {any} */ (p);
		await page.click("#missing");
		return "unreachable";
	} });
	assert.equal(bad.interactionOk, false, "a failing interaction is reported, not hidden");
	assert.ok(bad.interaction.length > 0, "the failure reason is recorded");

	console.log("PASS lab browser check: functional interaction, overflow caught, screenshot saved through the delivery store, failures reported");
} finally {
	await rm(root, { recursive: true, force: true });
}
