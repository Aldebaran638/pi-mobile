// Build and test a disposable copy. Only supervisor-owned releases are eligible for rollback or removal.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { releaseIds, releaseStore } from "./release-store.mjs";

const execute = promisify(execFile);
const mobile = process.env.PI_MOBILE_WORKSPACE || path.dirname(import.meta.dirname);
const resolverPath = "packages/coding-agent/src/experimental/source-resolver.ts";
const core = path.resolve(path.dirname(fileURLToPath(process.argv[2])), "../../../..");
const store = releaseStore(os.homedir(), mobile, core, process.env.PI_MOBILE_PORT);
const manifest = path.join(store, "healthy.json");
const sources = [
	"server",
	"themes",
	"docs/requirements.md",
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
];

function release(id, fallback = false) {
	if (!/^build-[a-zA-Z0-9]{6}$/.test(id)) throw new Error("Invalid release ID");
	const root = path.join(store, id);
	return {
		id,
		root,
		fallback,
		entry: path.join(fallback ? path.join(root, "mobile") : mobile, "server/server.mts"),
		resolver: fallback ? pathToFileURL(path.join(root, resolverPath)).href : process.argv[2],
		web: path.join(root, "mobile/frontend/dist"),
		workspace: mobile,
	};
}

export function healthy() {
	return releaseIds(store).map((id) => release(id, true));
}

export function promote(candidate, previous) {
	const prior = healthy();
	const ids = [
		candidate.id,
		...(previous ? [previous.id] : prior.map((item) => item.id).filter((id) => id !== candidate.id)),
	].slice(0, 2);
	fs.writeFileSync(`${manifest}.next`, JSON.stringify(ids), { mode: 0o600, flush: true });
	fs.renameSync(`${manifest}.next`, manifest);
	for (const item of prior) if (!ids.includes(item.id)) void discard(item);
}

export async function discard(candidate) {
	await rm(candidate.root, { recursive: true, force: true }).catch(() => console.error("Release cleanup failed"));
}

async function inputs() {
	const files = [
		[core, "package.json"],
		[core, "tsconfig.json"],
	];
	for (const entry of await readdir(path.join(core, "packages"), { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const dir = `packages/${entry.name}`;
		if (!fs.existsSync(path.join(core, dir, "src"))) continue;
		files.push([core, `${dir}/src`], [core, `${dir}/package.json`]);
	}
	for (const name of ["THEME_PLUGIN_SPEC.md", "THEME_PACK_AI_PROMPT.md", "THEME_PACK_DELIVERY.md"]) {
		if (fs.existsSync(path.join(mobile, "docs", name))) files.push([mobile, `docs/${name}`]);
	}
	for (const name of sources) files.push([mobile, name]);
	return files;
}

async function digest(dir, hash) {
	const info = await fs.promises.lstat(dir);
	if (info.isSymbolicLink()) throw new Error("Unexpected link in release sources");
	if (info.isDirectory()) {
		for (const name of (await readdir(dir)).sort()) {
			hash.update(name).update("\0");
			await digest(path.join(dir, name), hash);
		}
	} else
		hash
			.update(String(info.size))
			.update("\0")
			.update(await readFile(dir));
}

async function fingerprint(root) {
	const hash = createHash("sha256");
	for (const [base, name] of await inputs()) {
		hash.update(name).update("\0");
		await digest(path.join(root ? path.join(root, base === core ? "" : "mobile") : base, name), hash);
	}
	return hash.digest("hex");
}

export async function unchanged(candidate) {
	if (candidate.fingerprint !== (await fingerprint())) throw new Error("验证期间源码变化，请重新验证");
}

async function copyInputs(root) {
	for (const [base, name] of await inputs()) {
		const target = path.join(root, base === core ? "" : "mobile", name);
		await mkdir(path.dirname(target), { recursive: true });
		await cp(path.join(base, name), target, { recursive: true, verbatimSymlinks: true });
	}
	// Dependencies are shared. No agent settings, queue files, uploads, tokens or workspace edits are copied back.
	for (const [from, to] of [
		[core, root],
		[mobile, path.join(root, "mobile")],
		[path.join(mobile, "frontend"), path.join(root, "mobile/frontend")],
	]) {
		await symlink(path.join(from, "node_modules"), path.join(to, "node_modules"));
	}
	for (const name of await readdir(path.join(root, "packages"))) {
		const deps = path.join(core, "packages", name, "node_modules");
		if (fs.existsSync(deps)) await symlink(deps, path.join(root, "packages", name, "node_modules"));
	}
}

export async function prepare(signal) {
	await mkdir(store, { recursive: true, mode: 0o700 });
	const root = await mkdtemp(path.join(store, "build-"));
	const candidate = release(path.basename(root));
	let phase = "复制源码";
	try {
		await copyInputs(root);
		candidate.fingerprint = await fingerprint(root);
		const cwd = path.join(root, "mobile");
		const home = path.join(root, "test-home");
		await mkdir(home, { mode: 0o700 });
		const env = { PATH: process.env.PATH, HOME: home, PI_OFFLINE: "1", PI_CODING_AGENT_DIR: path.join(home, "agent") };
		const run = async (name, dir, ...args) => {
			phase = name;
			await execute(process.execPath, args, {
				cwd: dir,
				env,
				signal,
				timeout: 60000,
				killSignal: "SIGKILL",
				maxBuffer: 1024 * 1024,
			});
		};
		const web = path.join(cwd, "frontend");
		const loader = pathToFileURL(path.join(root, resolverPath)).href;
		await run("后端语法", cwd, "--experimental-strip-types", "--check", "server/server.mts");
		await run("交互测试", cwd, "--import", loader, "test/ui-bridge-test.mts");
		await run("任务测试", cwd, "--import", loader, "test/checklist-test.mts");
		await run("前端架构", web, "tools/check-architecture.mjs");
		await run("前端类型", web, "node_modules/typescript/bin/tsc", "--noEmit");
		await run(
			"前端回归",
			web,
			"node_modules/vitest/vitest.mjs",
			"--run",
			"test/taskBoard.test.tsx",
			"test/transport.test.ts",
			"test/interaction.test.tsx",
		);
		await run("前端构建", web, "node_modules/vite/bin/vite.js", "build");
		await rm(home, { recursive: true, force: true });
		phase = "源码一致性";
		await unchanged(candidate);
		return candidate;
	} catch {
		await discard(candidate);
		throw new Error(`隔离验证失败：${phase}`);
	}
}
