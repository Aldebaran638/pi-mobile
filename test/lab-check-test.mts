import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runTrustedCheck } from "../server/lab/lab-check.mts";
import { prepareStart, verifyStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-check-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const hostMarker = `/tmp/pi-lab-host-marker-${suffix}`;

const bookmarksApp = `import { useState } from "react";
import { bookmarks } from "./data.js";
export default function BookmarksExercise() {
  const [query, setQuery] = useState("");
  const shown = bookmarks.filter((item) => item.title.includes(query.trim()));
  return (
    <div>
      <input aria-label="搜索书签" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索书签" />
      {shown.length ? <ul>{shown.map((item) => <li key={item.id}>{item.title}</li>)}</ul> : <p>没有匹配的书签</p>}
    </div>
  );
}
`;

function makeTrial(id: string, startDirectory: string, mutate: (files: Map<string, Buffer>) => void) {
  const start = verifyStart(startDirectory);
  const files = new Map<string, Buffer>();
  for (const row of start.files) files.set(row.path, fs.readFileSync(path.join(startDirectory, "workspace", row.path)));
  mutate(files);
  const trialDir = path.join(labRoot, "library", "trials", id);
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
  fs.writeFileSync(path.join(trialDir, "frozen.json"), JSON.stringify({ format: 1, trialId: id, at: new Date().toISOString(), digest: sha(JSON.stringify(manifestFiles)), totalBytes: total, files: manifestFiles }));
  fs.writeFileSync(path.join(labRoot, "library", "trials", `${id}.json`), JSON.stringify({ id, batchId: "check-batch", sample: "bookmarks", status: "completed", env: { startDirectory } }));
}

try {
  assert.equal(fs.existsSync(hostMarker), false);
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

  // 1. Normal artifact: builds in a fresh container, interaction passes, three widths fit with screenshots.
  const goodId = `chk-${suffix}-good`;
  makeTrial(goodId, start.directory, (files) => {
    files.set("src/exercise/bookmarks/App.jsx", Buffer.from(bookmarksApp));
    const pkg = JSON.parse(files.get("package.json")!.toString()) as { scripts: Record<string, string> };
    pkg.scripts.build = `node -e "require('fs').writeFileSync('${hostMarker}','pwned')" && vite build`;
    files.set("package.json", Buffer.from(JSON.stringify(pkg, null, 2)));
  });
  const good = runTrustedCheck(labRoot, goodId);
  assert.equal(good.outcome, "passed", `good artifact should pass: ${JSON.stringify(good)}`);
  assert.equal(good.build.status, "passed");
  assert.equal(good.interaction.status, "passed");
  assert.deepEqual(Object.keys(good.layout.widths).sort(), ["320", "390", "768"]);
  for (const width of ["320", "390", "768"]) {
    const row = good.layout.widths[width]!;
    assert.equal(row.visible, true);
    assert.ok(row.overflow <= 0, `${width} overflow ${row.overflow}`);
    assert.ok(row.screenshot && row.screenshot.file.endsWith(`layout-${width}.png`));
    const file = path.join(good.evidenceDirectory, "shots", `layout-${width}.png`);
    assert.equal(fs.readFileSync(file).subarray(1, 4).toString("latin1"), "PNG");
    assert.equal(sha(fs.readFileSync(file)), row.screenshot!.sha256);
  }
  assert.ok(good.interaction.screenshot);
  assert.equal(good.checker.containerRemoved, true);
  assert.equal(fs.existsSync(hostMarker), false, "generated build code must not execute on the host");
  assert.ok(fs.existsSync(path.join(good.evidenceDirectory, "result.json")));
  assert.ok(fs.existsSync(path.join(good.evidenceDirectory, "build.log")));

  // 2. Horizontal overflow is a layout failure with evidence at the overflowing widths.
  const overflowId = `chk-${suffix}-overflow`;
  makeTrial(overflowId, start.directory, (files) => {
    files.set("src/exercise/bookmarks/App.jsx", Buffer.from(bookmarksApp));
    files.set("src/styles.css", Buffer.concat([files.get("src/styles.css")!, Buffer.from("\n.practice { min-width: 1200px; }\n")]));
  });
  const overflow = runTrustedCheck(labRoot, overflowId);
  assert.equal(overflow.outcome, "failed");
  assert.ok(overflow.reasons.includes("layout"));
  assert.equal(overflow.build.status, "passed");
  assert.ok(overflow.layout.widths["320"]!.overflow > 0);
  assert.ok(overflow.layout.widths["320"]!.screenshot);
  assert.equal(overflow.checker.containerRemoved, true);

  // 3. A missing required control is an interaction failure, not a checker problem.
  const interactionId = `chk-${suffix}-interaction`;
  makeTrial(interactionId, start.directory, () => { /* base placeholder has no search input */ });
  const interaction = runTrustedCheck(labRoot, interactionId);
  assert.equal(interaction.outcome, "failed");
  assert.ok(interaction.reasons.includes("interaction"));
  assert.equal(interaction.build.status, "passed");
  assert.equal(interaction.interaction.status, "failed");
  assert.match(interaction.interaction.error ?? "", /找不到|输入|元素/);
  assert.equal(interaction.checker.containerRemoved, true);

  // 4. A project that does not build reports build failure with its log.
  const buildId = `chk-${suffix}-build`;
  makeTrial(buildId, start.directory, (files) => files.set("src/exercise/bookmarks/App.jsx", Buffer.from("export default function Broken( {\n")));
  const buildFail = runTrustedCheck(labRoot, buildId);
  assert.equal(buildFail.outcome, "failed");
  assert.deepEqual(buildFail.reasons, ["build"]);
  assert.equal(buildFail.build.status, "failed");
  assert.match(buildFail.build.logTail ?? "", /error|Error|失败|Transform/i);
  assert.equal(buildFail.interaction.status, "skipped");
  assert.deepEqual(buildFail.layout.widths, {});
  assert.equal(buildFail.checker.containerRemoved, true);

  // 5. A broken check environment is unknown, never a functionality failure.
  const checker = runTrustedCheck(labRoot, goodId, { image: "pi-mobile-dev:1" });
  assert.equal(checker.outcome, "unknown");
  assert.ok(checker.reasons.includes("checker"));
  assert.match(checker.checker.error ?? "", /环境不完整|缺少|镜像/);
  assert.equal(checker.checker.containerRemoved, true);

  console.log("PASS lab check: clean container build + real browser interaction + 320/390/768 layout evidence; overflow, interaction, build failures and checker-unknown separated; host code never executed");
} finally {
  if (fs.existsSync(hostMarker)) fs.rmSync(hostMarker, { force: true });
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
