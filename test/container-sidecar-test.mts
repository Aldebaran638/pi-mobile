// Sidecar egress: the dev container may only reach the gateway, which proxies the allowed target.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { create, exec, inspect, remove, start, stop } from "../server/containers/containers.mts";
import { NetworkRules } from "../server/network/network-rules.mts";

const suffix = Math.random().toString(36).slice(2, 8);
const name = `test-sidecar-${suffix}`;
const network = `${name}-net`;
const gatewayName = `${name}-gw`;
const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-sidecar-"));
const ruleDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-sidecar-rules-"));
const ruleFile = path.join(ruleDir, "rules.json");
const logFile = path.join(ruleDir, "rejections.jsonl");
const repo = path.resolve(import.meta.dirname, "..");
const gatewayPort = 3128;
let devCreated = false;

const docker = (args: string[], timeout = 30_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const inside = (script: string) =>
	spawnSync("docker", ["exec", "-w", "/workspace", "--user", "node", name, "node", "-e", script], { encoding: "utf8", timeout: 20_000 });
const images = () => docker(["images", "--format", "{{.Repository}}:{{.Tag}}"]).stdout.split("\n");

try {
	const image = images().find(line => line.startsWith("pi-mobile-dev"));
	assert.ok(image, "the dev image exists");
	assert.equal(docker(["network", "create", network]).status, 0, "network created");

	// Allow one target; the fixture page is served inside the gateway container for this check only.
	new NetworkRules(ruleFile).save({ global: [{ host: "127.0.0.1", port: 8080, allow: true }], containers: {} });
	fs.writeFileSync(logFile, "");
	const gateway = docker([
		"run", "-d", "--name", gatewayName, "--network", network, "--network-alias", "gw",
		"-v", `${path.join(repo, "server/network")}:/gw:ro`,
		"-v", `${path.join(repo, "containers/dev/gateway-runner.mjs")}:/runner.mjs:ro`,
		"-v", `${path.join(ruleDir, "rules.json")}:/rules.json:ro`,
		"-e", "RULES_FILE=/rules.json",
		"-e", `LOG_FILE=/logs/rejections.jsonl`,
		"-e", `DEFAULT_CONTAINER=${name}`,
		"-e", `PORT=${gatewayPort}`,
		"-e", "FIXTURE_TARGET=1",
		"--entrypoint", "node", image, "--experimental-strip-types", "/runner.mjs",
	]);
	assert.equal(gateway.status, 0, `gateway container started: ${gateway.stderr}`);

	const info = create({
		name,
		workspace: { kind: "bind", path: hostDir },
		egress: { proxy: `gw:${gatewayPort}` },
	});
	devCreated = true;
	assert.equal(info.workspace.type, "bind");
	docker(["network", "connect", network, name]);
	start(name);

	let guarded = false;
	for (let i = 0; i < 50 && !guarded; i++) {
		const rules = docker(["exec", "--user", "root", name, "iptables", "-S", "OUTPUT"]);
		guarded = (rules.stdout ?? "").includes("REJECT");
		if (!guarded) await new Promise(resolve => setTimeout(resolve, 200));
	}
	assert.ok(guarded, "the egress guard is installed");

	// Wait for the sidecar to answer before judging the proxied request.
	let ready = false;
	for (let i = 0; i < 40 && !ready; i++) {
		const probe = inside("const s=require('net').connect(3128,'gw');s.setTimeout(1000);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',e=>console.log('ERR:'+e.code));s.on('timeout',()=>{console.log('TIMEOUT');s.destroy()})");
		ready = (probe.stdout ?? "").includes("OPEN");
		if (!ready) await new Promise(resolve => setTimeout(resolve, 250));
	}
	assert.ok(ready, "the gateway is reachable");

	// 1. Direct egress outside the gateway is refused by the guard.
	const direct = inside("const s=require('net').connect(443,'1.1.1.1');s.setTimeout(4000);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',e=>console.log('ERR:'+e.code));s.on('timeout',()=>{console.log('TIMEOUT');s.destroy()})");
	assert.match(direct.stdout, /ERR:|TIMEOUT/, `direct egress must fail, saw ${direct.stdout}${direct.stderr}`);

	// 2. The gateway proxies the allowed target.
	const proxied = inside(
		"const http=require('http');const r=http.request({host:'gw',port:3128,path:'http://127.0.0.1:8080/',headers:{host:'127.0.0.1:8080'}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>console.log(res.statusCode+':'+b))});r.on('error',e=>console.log('ERR:'+e.message));r.end()",
	);
	assert.match(proxied.stdout, /200:target-ok/, `the gateway proxies the allowed target, saw ${proxied.stdout}${proxied.stderr}`);

	// 3. A target outside the rules is refused.
	const blocked = inside(
		"const http=require('http');const r=http.request({host:'gw',port:3128,path:'http://blocked.example/',headers:{host:'blocked.example'}},res=>{res.resume();res.on('end',()=>console.log(res.statusCode))});r.on('error',e=>console.log('ERR:'+e.message));r.end()",
	);
	assert.match(blocked.stdout, /403/, `an unlisted target is refused, saw ${blocked.stdout}${blocked.stderr}`);

	// 4. Restart keeps the workspace; deletion keeps host data.
	exec(name, ["sh", "-c", "echo kept > /workspace/kept.txt"]);
	stop(name);
	start(name);
	assert.equal(fs.readFileSync(path.join(hostDir, "kept.txt"), "utf8").trim(), "kept", "the bound workspace survives a restart");
	assert.equal(inspect(name)?.running, true);
	remove(name);
	devCreated = false;
	assert.equal(fs.readFileSync(path.join(hostDir, "kept.txt"), "utf8").trim(), "kept", "deletion keeps host data");

	console.log("PASS container sidecar egress: direct blocked, gateway proxies allowed target, restart and delete keep data");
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