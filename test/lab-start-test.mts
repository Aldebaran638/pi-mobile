import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prepareStart, verifyStart, type PrepareInput } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const base = path.join(repo, "containers/lab/frontend-base");
const root = mkdtempSync(path.join(tmpdir(), "lab-start-"));
const skill = path.join(root, "skill-src");
mkdirSync(path.join(skill, "references"), { recursive: true });
mkdirSync(path.join(skill, "scripts"), { recursive: true });
mkdirSync(path.join(skill, "assets"), { recursive: true });
writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: demo\n---\nUse tokens.\n");
writeFileSync(path.join(skill, "references/guide.md"), "guide content\n");
writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
writeFileSync(path.join(skill, "ignored.md"), "not a resource\n");

const constraints = [
  { name: "project-rules.md", file: path.join(repo, "docs/frontend-rules.md") },
  { name: "dev-conventions.md", file: path.join(repo, "docs/dev-conventions.md") },
];
const versions: PrepareInput["versions"] = {
  image: "pi-mobile-dev-base:1@sha256:" + "a".repeat(64), pi: "1.7.0", mobile: "build-test", checks: "base-1",
  model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: { temperature: 1, maxTokens: 8192 } },
  tools: ["read", "bash", "edit", "write"],
};
const input = (destination: string, patch: Partial<PrepareInput> = {}): PrepareInput => ({
  root, destination: path.join(root, destination), baseDir: base,
  question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
  constraints, skill: { name: "frontend", dir: skill }, versions, ...patch,
});

try {
  // 1. Whitelist copies the real project pieces and ignores hidden files, caches, dist and secrets.
  const copy = path.join(root, "base-copy");
  cpSync(base, copy, { recursive: true });
  writeFileSync(path.join(copy, ".env"), "SECRET=1\n");
  writeFileSync(path.join(copy, "src/.hidden.ts"), "secret");
  mkdirSync(path.join(copy, "node_modules"), { recursive: true });
  writeFileSync(path.join(copy, "node_modules/x.js"), "x");
  mkdirSync(path.join(copy, "dist"), { recursive: true });
  writeFileSync(path.join(copy, "dist/app.js"), "x");
  writeFileSync(path.join(copy, "hidden-checks.json"), "{}");
  const first = prepareStart(input("start-a", { baseDir: copy }));
  const paths = first.manifest.files.map((row) => row.path);
  for (const needed of ["package.json", "package-lock.json", "index.html", "vite.config.js", "src/main.jsx", "src/theme/tokens.css", "src/components/Primitives.jsx", "test/base.test.mjs", "src/exercise/bookmarks/data.js"]) assert.ok(paths.includes(needed), needed);
  for (const excluded of [".env", "src/.hidden.ts", "node_modules/x.js", "dist/app.js", "hidden-checks.json"]) assert.ok(!paths.includes(excluded), excluded);
  assert.equal(readFileSync(path.join(first.directory, "workspace/package.json"), "utf8"), readFileSync(path.join(base, "package.json"), "utf8"));
  // Two preparations from the same source have the same digest and identical workspace bytes.
  const second = prepareStart(input("start-b", { baseDir: copy }));
  assert.equal(second.manifest.digest, first.manifest.digest);
  for (const row of first.manifest.files) assert.deepEqual(readFileSync(path.join(first.directory, "workspace", row.path)), readFileSync(path.join(second.directory, "workspace", row.path)));
  assert.equal(verifyStart(first.directory).digest, first.manifest.digest);

  // 2. Question, constraints and Skill resources are frozen by content; edited prompts drop the old check.
  const original = first.manifest.question;
  assert.equal(original.checkMode, "sample");
  assert.ok(original.check && original.check.includes("恢复四条"));
  assert.deepEqual(first.manifest.constraints.map((row) => row.name), ["dev-conventions.md", "project-rules.md"]);
  const skillFiles = first.manifest.skills[0]!.files.map((row) => row.path);
  assert.deepEqual(skillFiles, ["SKILL.md", "assets/sample.txt", "references/guide.md", "scripts/check.sh"]);
  assert.throws(() => prepareStart(input("start-edited", { question: { sample: "bookmarks", prompt: "新题。", generic: false } })), /通用检查/);
  const edited = prepareStart(input("start-generic", { question: { sample: "bookmarks", prompt: "新题。", generic: true } }));
  assert.equal(edited.manifest.question.checkMode, "generic");
  assert.equal(edited.manifest.question.check, null);
  assert.notEqual(edited.manifest.digest, first.manifest.digest);
  assert.equal(edited.manifest.versions.model.provider, "intranet");
  assert.deepEqual(edited.manifest.versions.tools, ["bash", "edit", "read", "write"]);

  // 3. Drift, missing files, extra files and tampering are all refused on verification.
  const drift = path.join(root, "start-drift");
  cpSync(first.directory, drift, { recursive: true });
  writeFileSync(path.join(drift, "workspace/src/main.jsx"), "// changed\n");
  assert.throws(() => verifyStart(drift), /内容已变化/);
  const extra = path.join(root, "start-extra");
  cpSync(first.directory, extra, { recursive: true });
  writeFileSync(path.join(extra, "workspace/src/extra.js"), "x");
  assert.throws(() => verifyStart(extra), /文件集合/);
  const missing = path.join(root, "start-missing");
  cpSync(first.directory, missing, { recursive: true });
  rmSync(path.join(missing, "meta/skills/frontend/references/guide.md"));
  assert.throws(() => verifyStart(missing), /文件集合/);
  const tampered = path.join(root, "start-tampered");
  cpSync(first.directory, tampered, { recursive: true });
  const manifest = JSON.parse(readFileSync(path.join(tampered, "manifest.json"), "utf8"));
  manifest.versions.model.provider = "paid";
  writeFileSync(path.join(tampered, "manifest.json"), JSON.stringify(manifest));
  assert.throws(() => verifyStart(tampered), /intranet|摘要/);
  const questionTamper = path.join(root, "start-question");
  cpSync(first.directory, questionTamper, { recursive: true });
  writeFileSync(path.join(questionTamper, "meta/question.json"), JSON.stringify({ ...first.manifest.question, prompt: "偷换" }));
  assert.throws(() => verifyStart(questionTamper), /题面记录/);

  // 4. Missing or unsafe inputs stop preparation before a start point exists.
  const broken = path.join(root, "base-broken");
  cpSync(base, broken, { recursive: true });
  rmSync(path.join(broken, "package-lock.json"));
  assert.throws(() => prepareStart(input("start-broken", { baseDir: broken })), /package-lock/);
  const symlinked = path.join(root, "base-symlink");
  cpSync(base, symlinked, { recursive: true });
  symlinkSync("/etc/hostname", path.join(symlinked, "src/leak.js"));
  assert.throws(() => prepareStart(input("start-symlink", { baseDir: symlinked })), /符号链接/);
  assert.throws(() => prepareStart(input("start-outside", { destination: path.join(tmpdir(), "pi-lab-outside-" + process.pid) })), /实验根目录/);
  assert.throws(() => prepareStart(input("start-a")), /已存在/);
  assert.throws(() => prepareStart(input("start-model", { versions: { ...versions, model: { ...versions.model, provider: "paid" as "intranet" } } })), /intranet/);
  assert.throws(() => prepareStart(input("start-empty-tools", { versions: { ...versions, tools: [] } })), /工具/);
  assert.throws(() => prepareStart(input("start-blank-image", { versions: { ...versions, image: " " } })), /版本字段/);
  assert.throws(() => prepareStart(input("start-dupe", { constraints: [constraints[0]!, constraints[0]!] })), /重复/);
  assert.throws(() => prepareStart(input("start-no-constraint", { constraints: [] })), /项目约束/);
  const skillLink = path.join(root, "skill-link");
  cpSync(skill, skillLink, { recursive: true });
  symlinkSync("/etc/hostname", path.join(skillLink, "assets/leak.txt"));
  assert.throws(() => prepareStart(input("start-skill-link", { skill: { name: "frontend", dir: skillLink } })), /符号链接/);
  const skillEmpty = path.join(root, "skill-empty");
  mkdirSync(skillEmpty);
  assert.throws(() => prepareStart(input("start-skill-empty", { skill: { name: "frontend", dir: skillEmpty } })), /SKILL\.md/);
  assert.throws(() => prepareStart(input("start-no-file", { constraints: [{ name: "missing.md", file: path.join(root, "nope.md") }] })), /约束文件/);
  console.log("PASS lab start: whitelist copy, digest determinism, frozen question/Skill/versions, drift and unsafe input refusal");
} finally {
  rmSync(root, { recursive: true, force: true });
}
