import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractTrialArtifacts, readArtifactBlob } from "../server/lab/lab-artifact.mts";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { startTrial, type TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart, verifyStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-artifact-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const destroyed = new Set<string>();
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

function cleanupTrials() {
  const dir = path.join(labRoot, "library", "trials");
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8")) as TrialRecord;
      if (record.env && !destroyed.has(record.env.name)) {
        destroyLabEnv(record.env);
        destroyed.add(record.env.name);
      }
    } catch { /* Best effort. */ }
  }
}

function writeFrozen(trialId: string, startDirectory: string, mutate: (files: Map<string, Buffer>) => void) {
  const start = verifyStart(startDirectory);
  const files = new Map<string, Buffer>();
  for (const row of start.files) files.set(row.path, fs.readFileSync(path.join(startDirectory, "workspace", row.path)));
  mutate(files);
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  const frozenDir = path.join(trialDir, "frozen");
  fs.mkdirSync(frozenDir, { recursive: true });
  const manifestFiles = [];
  let total = 0;
  for (const [rel, data] of files) {
    const full = path.join(frozenDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
    manifestFiles.push({ path: rel, sha256: sha(data), size: data.length });
    total += data.length;
  }
  fs.writeFileSync(path.join(trialDir, "frozen.json"), JSON.stringify({ format: 1, trialId, at: new Date().toISOString(), digest: sha(JSON.stringify(manifestFiles)), totalBytes: total, files: manifestFiles }));
  fs.writeFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), JSON.stringify({ id: trialId, batchId: "synthetic", status: "completed", env: { startDirectory } }));
  return { trialDir, frozenDir, files };
}

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rules = path.join(root, "rules.md");
  fs.writeFileSync(rules, "# 前端规则\n不要横向溢出。\n");
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });
  process.env.PI_MOBILE_LAB_MOCK = "1";

  // 1. Real rework trial: build artifacts and screenshots are extracted content-addressed in the lab archive.
  const rework = await startTrial({
    labRoot, batchId: `art-${suffix}`, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "rework", maxRequests: 20, timeoutMs: 120_000,
  });
  assert.equal(rework.record.status, "completed");
  const reworkIndex = extractTrialArtifacts(labRoot, rework.record.id, { startDirectory: start.directory });
  assert.ok(reworkIndex.validatedFiles > 15);
  assert.ok(reworkIndex.artifacts.some((row) => row.path === "dist/index.html" && row.mimeType === "text/html"));
  assert.ok(reworkIndex.artifacts.some((row) => row.path.startsWith("dist/assets/") && row.path.endsWith(".js")));
  const shot = reworkIndex.screenshots.find((row) => row.path === ".lab/screenshots/draft.png");
  assert.ok(shot && shot.mimeType === "image/png");
  const shotBlob = readArtifactBlob(labRoot, shot.sha256);
  assert.equal(shotBlob.subarray(1, 4).toString("latin1"), "PNG");
  assert.equal(shotBlob.length, shot.size);
  assert.ok(reworkIndex.sourceDiff.files.every((row) => !row.path.startsWith("dist/") && !row.path.startsWith(".lab/") && row.path !== "AGENTS.md"));
  assert.ok(fs.existsSync(path.join(labRoot, "library", "trials", rework.record.id, "artifacts.json")));
  assert.equal(fs.existsSync(path.join(labRoot, "library", "deliveries")), false, "lab artifacts are not stored in the chat delivery store");

  // 2. Real observe trial: source change is captured as a patch and categorized apart from artifacts.
  const observe = await startTrial({
    labRoot, batchId: `art-${suffix}-obs`, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "observe", maxRequests: 20, timeoutMs: 90_000,
  });
  assert.equal(observe.record.status, "completed");
  const observeIndex = extractTrialArtifacts(labRoot, observe.record.id, { startDirectory: start.directory });
  const changed = observeIndex.sourceDiff.files.find((row) => row.path === "src/exercise/bookmarks/data.js");
  assert.ok(changed && changed.status === "modified" && changed.linesAdded >= 1);
  assert.ok(observeIndex.sourceDiff.patchSha256);
  const patch = readArtifactBlob(labRoot, observeIndex.sourceDiff.patchSha256!).toString("utf8");
  assert.match(patch, /^--- a\/src\/exercise\/bookmarks\/data\.js/m);
  assert.match(patch, /\+.*changed by observe sample/);

  // 3. Synthetic snapshot: added/deleted/modified source, logs and shared blob deduplication.
  const logs = new Map<string, Buffer>();
  const synthetic = writeFrozen(`syn-${suffix}-a`, start.directory, (files) => {
    files.set("src/exercise/bookmarks/data.js", Buffer.concat([files.get("src/exercise/bookmarks/data.js")!, Buffer.from("\n// edited\n")]));
    files.delete("src/exercise/signup/data.js");
    files.set("src/new-feature.js", Buffer.from("export const added = true;\n"));
    files.set("dist/app.js", Buffer.from("console.log('artifact');\n"));
    files.set("dist/shared.css", Buffer.from("body{color:black}\n"));
    files.set(".lab/logs/build.log", Buffer.from("build ok\n"));
    files.set(".lab/screenshots/shot.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    logs.set("dist/shared.css", Buffer.from("body{color:black}\n"));
  });
  const synA = extractTrialArtifacts(labRoot, `syn-${suffix}-a`, { startDirectory: start.directory });
  const statuses = new Map(synA.sourceDiff.files.map((row) => [row.path, row.status]));
  assert.equal(statuses.get("src/exercise/bookmarks/data.js"), "modified");
  assert.equal(statuses.get("src/new-feature.js"), "added");
  assert.equal(statuses.get("src/exercise/signup/data.js"), "deleted");
  assert.ok(!statuses.has("dist/app.js") && !statuses.has(".lab/logs/build.log"));
  assert.equal(synA.logs.length, 1);
  assert.equal(synA.logs[0]!.mimeType, "text/plain");
  assert.equal(synA.artifacts.length, 2);
  assert.equal(synA.screenshots.length, 1);
  assert.equal(synA.totals.blobs, 4 + 1); // 2 artifacts + log + screenshot + patch blob
  void synthetic;
  // A second trial with the same dist file reuses the same content-addressed blob.
  writeFrozen(`syn-${suffix}-b`, start.directory, (files) => {
    files.set("dist/shared.css", Buffer.from("body{color:black}\n"));
  });
  const synB = extractTrialArtifacts(labRoot, `syn-${suffix}-b`, { startDirectory: start.directory });
  const sharedA = synA.artifacts.find((row) => row.path === "dist/shared.css")!;
  const sharedB = synB.artifacts.find((row) => row.path === "dist/shared.css")!;
  assert.equal(sharedA.sha256, sharedB.sha256);
  assert.deepEqual(readArtifactBlob(labRoot, sharedA.sha256), logs.get("dist/shared.css"));
  assert.equal(fs.readdirSync(path.join(labRoot, "library", "artifacts", "blobs", sharedA.sha256.slice(0, 2))).filter((name) => name === sharedA.sha256).length, 1);

  // 4. Path, link, size and content validation reject invalid snapshots with readable errors.
  const tamperDir = path.join(labRoot, "library", "trials", `syn-${suffix}-a`);
  const beforeFiles = fs.readFileSync(path.join(tamperDir, "frozen.json"), "utf8");
  fs.writeFileSync(path.join(tamperDir, "frozen", "src/new-feature.js"), "changed after freeze\n");
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-a`, { startDirectory: start.directory }), /内容校验失败|大小不一致/);
  fs.writeFileSync(path.join(tamperDir, "frozen.json"), beforeFiles);
  const originalData = fs.readFileSync(path.join(tamperDir, "frozen", "src/new-feature.js"));
  fs.writeFileSync(path.join(tamperDir, "frozen", "extra.js"), "extra\n");
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-a`, { startDirectory: start.directory }), /集合|清单外/);
  fs.rmSync(path.join(tamperDir, "frozen", "extra.js"));
  fs.symlinkSync("/etc/hostname", path.join(tamperDir, "frozen", "link.js"));
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-a`, { startDirectory: start.directory }), /符号链接/);
  fs.rmSync(path.join(tamperDir, "frozen", "link.js"));
  const pathDir = writeFrozen(`syn-${suffix}-path`, start.directory, (files) => files.set("dist/app.js", Buffer.from("x")));
  const pathManifest = JSON.parse(fs.readFileSync(path.join(pathDir.trialDir, "frozen.json"), "utf8")) as { files: { path: string; sha256: string; size: number }[] };
  pathManifest.files.push({ path: "../escape.js", sha256: sha("x"), size: 1 });
  fs.writeFileSync(path.join(pathDir.trialDir, "frozen.json"), JSON.stringify(pathManifest));
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-path`, { startDirectory: start.directory }), /路径|越界/);
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-b`, { startDirectory: start.directory, maxFileBytes: 10 }), /超过大小上限/);
  assert.throws(() => extractTrialArtifacts(labRoot, `syn-${suffix}-b`, { startDirectory: start.directory, maxTotalBytes: 50 }), /总大小上限/);
  assert.throws(() => extractTrialArtifacts(labRoot, `missing-${suffix}`), /没有冻结成果/);
  // Failed/unknown start still leaves artifacts readable with an explicit source-diff error.
  const orphanDir = writeFrozen(`syn-${suffix}-orphan`, start.directory, (files) => files.set("dist/app.js", Buffer.from("orphan artifact\n")));
  fs.writeFileSync(path.join(labRoot, "library", "trials", `syn-${suffix}-orphan.json`), JSON.stringify({ id: `syn-${suffix}-orphan`, status: "failed", env: { startDirectory: path.join(root, "gone-start") } }));
  const orphan = extractTrialArtifacts(labRoot, `syn-${suffix}-orphan`);
  assert.match(orphan.sourceDiff.error ?? "", /起点不可用/);
  assert.ok(orphan.artifacts.some((row) => row.path === "dist/app.js"));
  void originalData;
  void orphanDir;
  void observe;
  void rework;

  console.log("PASS lab artifact: content-addressed source diff, artifacts, logs and screenshots validated for path/link/size/hash without touching chat deliveries");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
