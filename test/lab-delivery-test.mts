import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { startTrial } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-delivery-"));
const labRoot = path.join(root, "lab");
const batchId = `batch-${Math.random().toString(36).slice(2, 8)}`;
const owner = `owner-${Math.random().toString(36).slice(2, 8)}`;
let envDestroyed = false;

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
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["bash", "edit", "read", "write", "lab_build", "lab_check", "lab_screenshot"] },
  });
  assert.equal(docker(["image", "inspect", "pi-mobile-lab:1"]).status, 0, "lab image must exist for build/screenshot rehearsal");
  process.env.PI_MOBILE_LAB_MOCK = "1";
  const { record } = await startTrial({
    labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "rework", maxRequests: 20, timeoutMs: 120_000,
  });
  assert.ok(record.env);
  assert.equal(record.status, "completed");
  assert.equal(record.requests, 8);
  assert.deepEqual(record.toolCalls, ["write", "lab_check", "lab_build", "lab_screenshot", "lab_read_image", "write", "lab_check"]);
  assert.equal(record.finalText, "已修复并重新通过检查，交付完成。");
  assert.equal(record.delivery?.text, "已修复并重新通过检查，交付完成。");
  assert.ok(!record.finalText?.includes("初稿"));

  // The scripted calls hit real tools: a failed check, a real screenshot, reading that image, a repair, then a pass.
  const raw = (docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "").trim().split("\n").filter(Boolean);
  assert.equal(raw.length, 8);
  const failed = raw.findIndex((line) => line.includes("检查失败"));
  const passed = raw.findIndex((line) => line.includes("检查通过"));
  assert.ok(failed >= 0 && passed > failed, `expected failed check before passing check, indexes ${failed}/${passed}`);
  assert.ok(raw.some((line) => line.includes("iVBORw0KGgo")), "the screenshot PNG reached the model as an image");
  assert.ok(raw.some((line) => line.includes("构建成功")));

  // Delivery froze the final working tree, including built output and screenshot, without node_modules.
  const delivery = record.delivery!;
  assert.ok(delivery.files.some((row) => row.path === "src/exercise/bookmarks/data.js"));
  assert.ok(delivery.files.some((row) => row.path === ".lab/screenshots/draft.png"));
  assert.ok(delivery.files.some((row) => row.path === "dist/index.html"));
  assert.ok(!delivery.files.some((row) => row.path.startsWith("node_modules")));
  assert.equal(fs.existsSync(path.join(delivery.directory, "node_modules")), false);
  const frozenData = fs.readFileSync(path.join(delivery.directory, "src/exercise/bookmarks/data.js"), "utf8");
  assert.equal(frozenData.includes("色彩手册"), true);
  assert.equal(frozenData.includes("坏标题"), false);
  const png = fs.readFileSync(path.join(delivery.directory, ".lab/screenshots/draft.png"));
  assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
  const saved = JSON.parse(fs.readFileSync(path.join(labRoot, "library/trials", record.id, "frozen.json"), "utf8"));
  assert.equal(saved.digest, delivery.digest);
  assert.deepEqual(saved.files, delivery.files);
  const baseTest = spawnSync("node", ["--test", "test/base.test.mjs"], { cwd: delivery.directory, encoding: "utf8" });
  assert.equal(baseTest.status, 0, `frozen snapshot tests failed: ${baseTest.stdout}${baseTest.stderr}`);

  // Writes stop at delivery: no more model requests and the container file stays at the frozen version.
  await new Promise((resolve) => setTimeout(resolve, 400));
  const rawAfter = (docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "").trim().split("\n").filter(Boolean);
  assert.equal(rawAfter.length, 8);
  const containerData = (docker(["exec", "--user", "node", record.env.container, "cat", "/workspace/src/exercise/bookmarks/data.js"]).stdout ?? "");
  assert.equal(containerData, frozenData);

  destroyLabEnv(record.env);
  envDestroyed = true;
  console.log(`PASS lab delivery: draft -> failed check -> build -> screenshot -> read image -> repair -> pass, frozen ${delivery.files.length} files at first final answer`);
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  if (!envDestroyed) {
    const dir = path.join(labRoot, "library/trials");
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir)) {
        const file = path.join(dir, entry + ".json");
        if (!fs.existsSync(file)) continue;
        try { const saved = JSON.parse(fs.readFileSync(file, "utf8")); if (saved.env) destroyLabEnv(saved.env); } catch { /* Fallback below. */ }
      }
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
