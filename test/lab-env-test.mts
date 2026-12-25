import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { list } from "../server/containers/containers.mts";
import { createLabEnv, destroyLabEnv, type LabEnv } from "../server/lab/lab-env.mts";
import { NetworkRules } from "../server/network/network-rules.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const docker = (args: string[], input?: string, timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", input, timeout });
const must = (result: ReturnType<typeof docker>) => {
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
};
const inside = (name: string, script: string) => docker(["exec", "-w", "/workspace", "--user", "node", name, "node", "-e", script]);

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-env-"));
const suffix = Math.random().toString(36).slice(2, 8);
const name1 = `lab-${suffix}-a`;
const name2 = `lab-${suffix}-b`;
const owner = `batch-${suffix}`;
const live: LabEnv[] = [];
let prior: string[] = [];

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: demo\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide content\n");
  const rulesFile = path.join(root, "rules.json");
  new NetworkRules(rulesFile).save({ global: [{ host: "127.0.0.1", port: 8080, allow: true }], containers: {} });
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "project-rules.md", file: path.join(repo, "docs/frontend-rules.md") }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-dev:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["bash", "read", "edit", "write"] },
  });

  // Precheck failures must not create any docker resource or touch other containers.
  prior = must(docker(["ps", "-a", "--format", "{{.Names}}"])).split("\n").filter(Boolean);
  const tampered = path.join(root, "start-tampered");
  fs.cpSync(start.directory, tampered, { recursive: true });
  fs.writeFileSync(path.join(tampered, "workspace/src/main.jsx"), "// drift\n");
  assert.throws(() => createLabEnv({ labRoot: path.join(root, "lab"), name: `${name1}-x`, owner, startDirectory: tampered }), /内容已变化/);
  assert.notEqual(docker(["inspect", `${name1}-x`]).status, 0);
  assert.notEqual(docker(["volume", "inspect", `${name1}-x-workspace`]).status, 0);

  const env1 = createLabEnv({ labRoot: path.join(root, "lab"), name: name1, owner, startDirectory: start.directory, egress: { rulesFile, fixtureTarget: true } });
  live.push(env1);
  assert.equal(env1.startDigest, start.manifest.digest);
  // The lab container is not listed as a user dev container.
  assert.ok(!list().some((row) => row.name === name1));
  const info = JSON.parse(must(docker(["inspect", name1])));
  assert.equal(info[0].Config.Labels["pi-mobile.lab.owner"], owner);
  assert.equal(info[0].Config.Labels["pi-mobile.lab.start"], start.manifest.digest);
  assert.equal(info[0].HostConfig.Binds, null);
  assert.equal(info[0].Mounts.length, 2);
  for (const mount of info[0].Mounts) {
    assert.equal(mount.Type, "volume");
    assert.ok(mount.Name === env1.workspaceVolume || mount.Name === env1.homeVolume);
    assert.ok(mount.Destination === "/workspace" || mount.Destination === "/home/node/.pi");
  }
  assert.ok(!JSON.stringify(info[0]).includes("docker.sock"));
  assert.equal(info[0].HostConfig.NanoCpus, 1_000_000_000);
  assert.equal(info[0].HostConfig.Memory, 1024 * 1024 * 1024);
  assert.equal(info[0].HostConfig.PidsLimit, 512);
  assert.equal(info[0].HostConfig.NetworkMode, env1.network);

  // Frozen workspaces, Skill and constraints arrive; the hidden check and old sessions do not.
  const copied = must(docker(["exec", "--user", "node", name1, "cat", "/workspace/src/exercise/bookmarks/data.js"]));
  assert.equal(copied, fs.readFileSync(path.join(start.directory, "workspace/src/exercise/bookmarks/data.js"), "utf8"));
  assert.notEqual(docker(["exec", "--user", "node", name1, "test", "-e", "/workspace/src/cart.js"]).status, 0);
  assert.equal(must(docker(["exec", "--user", "node", name1, "cat", "/home/node/.pi/agent/skills/frontend/references/guide.md"])), "guide content\n");
  assert.equal(must(docker(["exec", "--user", "node", name1, "cat", "/home/node/.pi/lab/constraints/project-rules.md"])), fs.readFileSync(path.join(repo, "docs/frontend-rules.md"), "utf8"));
  const hidden = docker(["exec", "--user", "node", name1, "sh", "-c", "grep -R -F '恢复四条' /workspace /home/node/.pi"]);
  assert.notEqual(hidden.status, 0, "hidden check must not be inside the container");
  assert.equal(must(docker(["exec", "--user", "node", name1, "sh", "-c", "find /home/node/.pi -name '*.jsonl' -print"]), "").trim(), "");
  const providers = JSON.parse(must(docker(["exec", "--user", "node", name1, "cat", "/home/node/.pi/agent/models.json"])));
  assert.deepEqual(Object.keys(providers.providers), ["intranet"]);
  const settings = JSON.parse(must(docker(["exec", "--user", "node", name1, "cat", "/home/node/.pi/agent/settings.json"])));
  assert.equal(settings.defaultModel, "Muse-Glimmer-1.5-30B");
  assert.equal(settings.defaultThinkingLevel, "low");
  assert.notEqual(docker(["exec", "--user", "node", name1, "test", "-e", "/home/node/.pi/agent/auth.json"]).status, 0);

  // Two-layer egress gateway is active: direct egress rejected, allowed target proxied, unlisted refused.
  const direct = inside(name1, "const s=require('net').connect(443,'1.1.1.1');s.setTimeout(4000);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',e=>console.log('ERR:'+e.code));s.on('timeout',()=>{console.log('TIMEOUT');s.destroy()})");
  assert.match(direct.stdout, /ERR:|TIMEOUT/);
  const proxied = inside(name1, "const http=require('http');const r=http.request({host:'gw',port:3128,path:'http://127.0.0.1:8080/',headers:{host:'127.0.0.1:8080'}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>console.log(res.statusCode+':'+b))});r.on('error',e=>console.log('ERR:'+e.message));r.end()");
  assert.match(proxied.stdout, /200:target-ok/);
  const blocked = inside(name1, "const http=require('http');const r=http.request({host:'gw',port:3128,path:'http://blocked.example/',headers:{host:'blocked.example'}},res=>{res.resume();res.on('end',()=>console.log(res.statusCode))});r.on('error',e=>console.log('ERR:'+e.message));r.end()");
  assert.match(blocked.stdout, /403/);

  // Change the first trial's files and session, then run the same task again in a fresh environment.
  must(docker(["exec", "--user", "node", name1, "sh", "-c", "echo marker >> /workspace/src/exercise/bookmarks/App.jsx && mkdir -p /home/node/.pi/sessions && echo old > /home/node/.pi/sessions/old.jsonl"]));
  must(docker(["exec", "-d", "--user", "node", name1, "sleep", "30"]));
  const env2 = createLabEnv({ labRoot: path.join(root, "lab"), name: name2, owner, startDirectory: start.directory });
  live.push(env2);
  assert.equal(env2.startDigest, env1.startDigest);
  assert.equal(env2.network, undefined);
  assert.ok(!must(docker(["exec", "--user", "node", name2, "cat", "/workspace/src/exercise/bookmarks/App.jsx"])).includes("marker"));
  assert.equal(must(docker(["exec", "--user", "node", name2, "sh", "-c", "find /home/node/.pi -name '*.jsonl' -print"]), "").trim(), "");
  assert.ok(must(docker(["exec", "--user", "node", name1, "cat", "/workspace/src/exercise/bookmarks/App.jsx"])).includes("marker"));
  assert.ok(!fs.readFileSync(path.join(start.directory, "workspace/src/exercise/bookmarks/App.jsx"), "utf8").includes("marker"));
  const processes2 = must(docker(["exec", "--user", "node", name2, "sh", "-c", "ps -eo args | grep -c '[s]leep 30' || true"])).trim();
  assert.equal(processes2, "0", "first-round background process must not appear in the second container");

  // A stale container or leftover volume with the same name is refused, never adopted.
  assert.throws(() => createLabEnv({ labRoot: path.join(root, "lab"), name: name2, owner, startDirectory: start.directory }), /已存在或是残留/);
  must(docker(["rm", "-f", name1]));
  assert.throws(() => createLabEnv({ labRoot: path.join(root, "lab"), name: name1, owner, startDirectory: start.directory }), /已存在或是残留/);
  const removedStale = destroyLabEnv(env1);
  live.splice(live.indexOf(env1), 1);
  assert.ok(removedStale.removed.includes(env1.workspaceVolume));
  assert.notEqual(docker(["volume", "inspect", env1.workspaceVolume]).status, 0);

  // Ownership mismatch refuses teardown and leaves the environment intact.
  assert.throws(() => destroyLabEnv({ ...env2, owner: "other-owner" }), /不是这个实验/);
  assert.equal(docker(["inspect", name2]).status, 0);
  const destroyed = destroyLabEnv(env2);
  live.splice(live.indexOf(env2), 1);
  for (const item of [name2, env2.workspaceVolume, env2.homeVolume]) assert.notEqual(docker(["inspect", item]).status, 0);
  // Other containers (including development containers) were never touched.
  const after = must(docker(["ps", "-a", "--format", "{{.Names}}"])).split("\n").filter(Boolean);
  for (const name of prior) assert.ok(after.includes(name), `unrelated container disappeared: ${name}`);
  for (const name of after) if (!prior.includes(name)) assert.ok(name.startsWith("lab-"), `unexpected leftover ${name}`);
  console.log("PASS lab env: isolated volumes/session, no host mounts or credentials, hidden check absent, limits, egress rules, residual refusal and owned teardown");
} finally {
  for (const env of [...live]) {
    try { destroyLabEnv(env); } catch { docker(["rm", "-f", env.name]); docker(["rm", "-f", env.gateway ?? `${env.name}-gw`]); docker(["network", "rm", `${env.name}-net`]); docker(["volume", "rm", env.workspaceVolume, env.homeVolume]); }
  }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
