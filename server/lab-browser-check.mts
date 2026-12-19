// The isolated browser check for a frontend artifact: serve the task's produced files on a loopback
// port (so the page is read from the artifact, never the host), load it in a fresh Chromium at a given
// width, measure horizontal overflow, run the caller's functional interaction, and screenshot the
// result. The screenshot and any build output are returned as evidence that the caller saves through
// the delivery store, so the proof of a result is preserved like any delivery. A page that overflows
// or an interaction that fails is reported, not hidden.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import { setTimeout as wait } from "node:timers/promises";

const MIME: Record<string, string> = {
	".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
	".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
	".txt": "text/plain", ".md": "text/markdown",
};

/** The evidence an isolated artifact check produces. */
export interface ArtifactCheckEvidence {
	/** The measured horizontal overflow in px; 0 or negative means the page fits the width. */
	overflow: number;
	/** True when the caller's interaction ran and asserted without throwing. */
	interactionOk: boolean;
	/** What the interaction reported (its own message, or the error when it threw). */
	interaction: string;
	/** The screenshot the check captured, when one was requested. */
	screenshotPath?: string;
}

export interface ArtifactCheckOptions {
	/** The directory the produced files live in; it is served read-only on loopback. */
	artifactDir: string;
	/** The page to load, relative to artifactDir. */
	entry: string;
	/** The viewport width the check runs at. */
	width: number;
	height?: number;
	/** The functional check: load already happened; run it and return a report, or throw on failure. */
	interaction: (page: unknown) => Promise<string>;
	/** Where to save the screenshot; undefined skips the screenshot. */
	screenshot?: string;
	/** The chromium executable and the playwright-core module to use. */
	chrome?: string;
	playwrightPath?: string;
}

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const probe = net.createServer();
		probe.once("error", reject);
		probe.listen(0, "127.0.0.1", () => {
			const address = probe.address();
			const port = typeof address === "string" ? 0 : address.port;
			probe.close(() => resolve(port));
		});
	});
}

/** Serve a directory read-only on loopback; the returned server is closed by the caller. */
function serveDir(dir: string): http.Server {
	const root = path.resolve(dir);
	return http.createServer((req, res) => {
		const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
		const rel = url === "/" ? "index.html" : url.replace(/^\//, "");
		const file = path.resolve(root, rel);
		if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403); res.end(); return; }
		let data: Buffer;
		try {
			data = fs.readFileSync(file);
		} catch {
			res.writeHead(404); res.end("not found"); return;
		}
		res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
		res.end(data);
	});
}

/** Run an isolated browser check against a produced artifact; never reads the host's files. */
export async function runArtifactCheck(options: ArtifactCheckOptions): Promise<ArtifactCheckEvidence> {
	const { chromium } = await import(options.playwrightPath ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs");
	const chrome = options.chrome ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
	const port = await freePort();
	const server = serveDir(options.artifactDir);
	await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", () => resolve()));
	const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	try {
		const page = await browser.newPage();
		await page.setViewportSize({ width: options.width, height: options.height ?? 820 });
		await page.goto(`http://127.0.0.1:${port}/${options.entry}`, { waitUntil: "load", timeout: 15_000 });
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		let interactionOk = false;
		let interaction = "";
		try {
			interaction = await options.interaction(page);
			interactionOk = true;
		} catch (err) {
			interaction = err instanceof Error ? err.message : String(err);
		}
		let screenshotPath: string | undefined;
		if (options.screenshot) {
			screenshotPath = options.screenshot;
			fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
			await page.screenshot({ path: screenshotPath });
		}
		return { overflow, interactionOk, interaction, screenshotPath };
	} finally {
		await browser.close();
		server.close();
	}
}
