// Real egress check inside a guarded container: package managers, git, the model line and fetch.
// Each step is classified as ok / denied-by-rule / upstream-unreachable, so a configured rule is never
// mistaken for a working install.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { create, remove, start } from "../server/containers/containers.mts";
import { defaultRules, NetworkRules } from "../server/network/network-rules.mts";

const suffix = Math.random().toString(36).slice(2, 8);
const name = `test-install-${suffix}`;
const network = `${name}-net`;
const gatewayName = `${name}-gw`;
const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-install-"));
const ruleDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-install-rules-"));
const repo = path.resolve(import.meta.dirname, "..");
let created = false;

const docker = (args: string[], timeout = 60_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const run = (script: string, timeout = 120_000) =>
	spawnSync("docker", ["exec", "-w", "/workspace", "--user", "node", name, "sh", "-c", script], { encoding: "utf8", timeout });

type Outcome = "ok" | "denied" | "upstream" | "skipped";
const results: { step: string; outcome: Outcome; detail: string }[] = [];
/** Rule denials come from our gateway; anything else that fails is the network or the registry. */
function classify(step: string, output: string, code: number | null, skipReason?: string): Outcome {
	const text = output.trim();
	if (skipReason) {
		results.push({ step, outcome: "skipped", detail: skipReason });
		return "skipped";
	}
	if (code === 0) {
		results.push({ step, outcome: "ok", detail: text.slice(0, 120) });
		return "ok";
	}
	const denied = /403 Forbidden|拒绝访问|not permitted|denied/i.test(text);
	const outcome: Outcome = denied ? "denied" : "upstream";
	results.push({ step, outcome, detail: text.slice(0, 220) });
	return outcome;
}

try {
	const image = docker(["images", "--format", "{{.Repository}}:{{.Tag}}"]).stdout.split("\n").find(line => line.startsWith("pi-mobile-dev"));
	if (!image) throw new Error("the dev image is missing");
	docker(["network", "create", network]);
	new NetworkRules(path.join(ruleDir, "rules.json")).save(defaultRules());
	const gateway = docker([
		"run", "-d", "--name", gatewayName, "--network", network, "--network-alias", "gw",
		"-v", `${path.join(repo, "server/network")}:/gw:ro`,
		"-v", `${path.join(repo, "containers/dev/gateway-runner.mjs")}:/runner.mjs:ro`,
		"-v", `${path.join(ruleDir, "rules.json")}:/rules.json:ro`, "-v", `${ruleDir}:/logs`,
		"-e", "RULES_FILE=/rules.json", "-e", "PORT=3128", "-e", "LOG_FILE=/logs/rejections.jsonl", "-e", `DEFAULT_CONTAINER=${name}`,
		"--entrypoint", "node", image, "--experimental-strip-types", "/runner.mjs",
	]);
	if (gateway.status !== 0) throw new Error(`gateway failed: ${gateway.stderr}`);
	create({ name, workspace: { kind: "bind", path: hostDir }, egress: { proxy: "gw:3128" } });
	created = true;
	docker(["network", "connect", network, name]);
	start(name);

	let guarded = false;
	for (let i = 0; i < 60 && !guarded; i++) {
		const rules = docker(["exec", "--user", "root", name, "iptables", "-S", "OUTPUT"]);
		guarded = (rules.stdout ?? "").includes("REJECT");
		if (!guarded) await new Promise(resolve => setTimeout(resolve, 200));
	}
	if (!guarded) throw new Error("the egress guard did not start");

	const probe = run("node -e \"const s=require('net').connect(3128,'gw');s.setTimeout(1000);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',e=>console.log('ERR'));s.on('timeout',()=>{console.log('TIMEOUT');s.destroy()})\"");
	if (!(probe.stdout ?? "").includes("OPEN")) throw new Error("the gateway is not reachable from the container");

	// 1. npm: the registry is on the default allow list.
	const npm = run("npm view left-pad version --no-audit --no-fund 2>&1", 150_000);
	classify("npm view (registry.npmjs.org)", `${npm.stdout}${npm.stderr}`, npm.status);

	// 2. pip: only meaningful when the image ships python and pip.
	const pipVersion = run("command -v pip3 || command -v pip || true");
	const pip = (pipVersion.stdout ?? "").trim()
		? run("pip3 download six --no-deps --dest /tmp/pi-pip 2>&1 || pip download six --no-deps --dest /tmp/pi-pip 2>&1", 150_000)
		: undefined;
	classify("pip download (pypi.org)", `${pip?.stdout ?? ""}${pip?.stderr ?? ""}`, pip?.status ?? null, pip ? undefined : "镜像内没有 pip，需先在镜像里装 python/pip");

	// 3. git: only meaningful when the image ships git.
	const hasGit = (run("command -v git || true").stdout ?? "").trim();
	const git = hasGit ? run("git ls-remote --heads https://github.com/octocat/Hello-World.git 2>&1", 150_000) : undefined;
	classify("git ls-remote (github.com)", `${git?.stdout ?? ""}${git?.stderr ?? ""}`, git?.status ?? null, hasGit ? undefined : "镜像内没有 git，需先在镜像里装 git");

	// 4. The internal model line: a TCP handshake is enough to prove the rule works.
	const model = run("node -e \"const s=require('net').connect(18006,'10.252.221.218');s.setTimeout(6000);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',e=>console.log('ERR:'+e.code));s.on('timeout',()=>{console.log('TIMEOUT');s.destroy()})\"", 30_000);
	classify("model line (10.252.221.218:18006)", model.stdout ?? "", (model.stdout ?? "").includes("OPEN") ? 0 : 1);

	// 5. fetch through the gateway, with Node told to honour the proxy.
	const fetched = run("NODE_USE_ENV_PROXY=1 node --use-env-proxy -e \"fetch('https://registry.npmjs.org/left-pad').then(r=>console.log(r.status)).catch(e=>console.log('ERR:'+(e.cause?.code??e.message)))\" 2>&1", 60_000);
	classify("fetch (registry.npmjs.org)", fetched.stdout ?? "", (fetched.stdout ?? "").startsWith("200") ? 0 : 1);

	// 6. A target outside the rules must be refused by the gateway; the rejection log is the proof.
	const denied = run("NODE_USE_ENV_PROXY=1 node --use-env-proxy -e \"fetch('https://blocked.example/').then(r=>console.log(r.status)).catch(e=>console.log('ERR:'+(e.cause?.code??e.message)))\" 2>&1", 60_000);
	const logText = fs.readFileSync(path.join(ruleDir, "rejections.jsonl"), "utf8");
	const wasDenied = logText.includes("blocked.example");
	results.push({ step: "fetch (blocked.example)", outcome: wasDenied ? "denied" : "upstream", detail: wasDenied ? "网关记录到拒绝" : (denied.stdout ?? "").slice(0, 160) });

	console.log("container install probe");
	for (const item of results) console.log(`  ${item.outcome.toUpperCase().padEnd(9)} ${item.step} :: ${item.detail.replace(/\s+/g, " ").slice(0, 160)}`);
	const deniedTarget = results.find(item => item.step.includes("blocked.example"));
	if (!deniedTarget || deniedTarget.outcome !== "denied") console.log("  NOTE the blocked target was not refused by the gateway; check the rules before trusting this run");
} finally {
	if (created) {
		try {
			remove(name, { volumes: true });
		} catch {}
	}
	docker(["rm", "-f", gatewayName]);
	docker(["network", "rm", network]);
	fs.rmSync(hostDir, { recursive: true, force: true });
	fs.rmSync(ruleDir, { recursive: true, force: true });
}
process.exit(0);