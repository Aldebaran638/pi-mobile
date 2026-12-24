// Container fetches must cross the gateway every time: an allowed page works, a denied one is refused,
// and repeating the same URL still asks the gateway, so a tightened rule can never be served from cache.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { create, remove, start } from "../server/containers/containers.mts";
import { NetworkRules } from "../server/network/network-rules.mts";

const suffix = Math.random().toString(36).slice(2, 8);
const name = `test-fetch-${suffix}`;
const network = `${name}-net`;
const gatewayName = `${name}-gw`;
const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-fetch-container-"));
const ruleDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-fetch-rules-"));
const ruleFile = path.join(ruleDir, "rules.json");
const logFile = path.join(ruleDir, "rejections.jsonl");
const repo = path.resolve(import.meta.dirname, "..");
let devCreated = false;

const docker = (args: string[], timeout = 30_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const inside = (script: string, env: Record<string, string> = {}, nodeArgs: string[] = []) =>
	spawnSync(
		"docker",
		["exec", "-w", "/workspace", "--user", "node", ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), name, "node", ...nodeArgs, "-e", script],
		{ encoding: "utf8", timeout: 25_000 },
	);

try {
	const image = docker(["images", "--format", "{{.Repository}}:{{.Tag}}"]).stdout.split("\n").find(line => line.startsWith("pi-mobile-dev"));
	assert.ok(image, "the dev image exists");
	assert.equal(docker(["network", "create", network]).status, 0, "network created");

	// The gateway's fixture counts hits so a cached answer is impossible to confuse with a live one.
	new NetworkRules(ruleFile).save({ global: [{ host: "gw", port: 8080, allow: true }], containers: {} });
	fs.writeFileSync(logFile, "");
	const gateway = docker([
		"run", "-d", "--name", gatewayName, "--network", network, "--network-alias", "gw",
		"-v", `${path.join(repo, "server/network")}:/gw:ro`,
		"-v", `${path.join(repo, "containers/dev/gateway-runner.mjs")}:/runner.mjs:ro`,
		"-v", `${path.join(ruleDir, "rules.json")}:/rules.json:ro`,
		"-v", `${ruleDir}:/logs`,
		"-e", "RULES_FILE=/rules.json",
		"-e", `LOG_FILE=/logs/rejections.jsonl`,
		"-e", `DEFAULT_CONTAINER=${name}`,
		"-e", "PORT=3128",
		"-e", "FIXTURE_TARGET=1",
		"--entrypoint", "node", image, "--experimental-strip-types", "/runner.mjs",
	]);
	assert.equal(gateway.status, 0, `gateway container started: ${gateway.stderr}`);

	create({ name, workspace: { kind: "bind", path: hostDir }, egress: { proxy: "gw:3128" } });
	devCreated = true;
	docker(["network", "connect", network, name]);
	start(name);

	let guarded = false;
	for (let i = 0; i < 50 && !guarded; i++) {
		const rules = docker(["exec", "--user", "root", name, "iptables", "-S", "OUTPUT"]);
		guarded = (rules.stdout ?? "").includes("REJECT");
		if (!guarded) await new Promise(resolve => setTimeout(resolve, 200));
	}
	assert.ok(guarded, "the egress guard is installed");

	// Node's built-in fetch honours the proxy only when told to; that is what Pi does through its dispatcher.
	const fetchThroughProxy = (url: string) =>
		inside(
			`fetch(${JSON.stringify(url)}).then(async r=>console.log(r.status+':'+(await r.text()))).catch(e=>console.log('ERR:'+(e.cause?.code??e.message)))`,
			{ NODE_USE_ENV_PROXY: "1" },
			["--use-env-proxy"],
		);

	// 1. Allowed page is fetched through the gateway.
	const first = fetchThroughProxy("http://gw:8080/");
	assert.match(first.stdout, /200:target-ok/, `the allowed page is fetched, saw ${first.stdout}${first.stderr}`);

	// 2. Repeating it still crosses the gateway: the fixture answers every time, so caching cannot hide a rule change.
	const second = fetchThroughProxy("http://gw:8080/");
	assert.match(second.stdout, /200:target-ok/, `the repeat fetch also succeeds, saw ${second.stdout}${second.stderr}`);
	const hits = (docker(["exec", gatewayName, "cat", "/tmp/fixture-hits"]).stdout ?? "").trim();
	assert.equal(hits, "2", `both fetches reached the fixture, saw ${JSON.stringify(hits)}`);

	// 3. A denied target is refused by the gateway, so fetching cannot bypass the rules.
	const denied = fetchThroughProxy("http://blocked.example/");
	assert.match(denied.stdout, /403|ERR/, `a denied target does not succeed, saw ${denied.stdout}${denied.stderr}`);
	const logged = fs.readFileSync(logFile, "utf8");
	assert.ok(logged.includes("blocked.example"), `the refusal is logged, saw ${JSON.stringify(logged.slice(0, 200))}`);

	// 4. Without the proxy the container cannot reach the target at all.
	const bypass = inside(`fetch("http://gw:8080/").then(r=>console.log(r.status)).catch(e=>console.log("ERR:"+e.cause?.code))`, { NODE_USE_ENV_PROXY: "0" });
	assert.match(bypass.stdout, /ERR:/, `direct fetch must fail, saw ${bypass.stdout}${bypass.stderr}`);

	console.log("PASS container fetch: gateway every time, denied target refused, direct fetch impossible");
} finally {
	if (devCreated) {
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