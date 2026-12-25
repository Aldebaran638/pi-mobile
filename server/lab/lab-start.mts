// Freezes one clean starting point for an experiment: whitelisted project files, constraints, Skill resources,
// versions and the question. Every file is content-addressed; verification rejects drift before any model call.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { labSamples } from "../../frontend/src/domain/labSamples.ts";

const TOP_FILES = new Set(["package.json", "package-lock.json", "index.html", "vite.config.js", "vite.config.ts", "tsconfig.json", "README.md"]);
const TOP_DIRS = new Set(["src", "theme", "tools", "public", "test"]);
const SKILL_DIRS = new Set(["references", "scripts", "assets"]);
const REQUIRED_PROJECT = ["package.json", "package-lock.json", "index.html", "src/main.jsx"];
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export interface StartVersions {
  image: string;
  pi: string;
  mobile: string;
  model: { provider: "intranet"; id: string; thinking: string; params: Record<string, unknown> };
  tools: string[];
  checks: string;
}

export interface FrozenQuestion {
  sample: string;
  title: string;
  category: string;
  level: number;
  data: string;
  scope: string;
  prompt: string;
  review: string;
  checkMode: "sample" | "generic";
  check: string | null;
}

interface FileEntry { path: string; sha256: string; size: number }
export interface StartManifest {
  format: 1;
  digest: string;
  question: FrozenQuestion;
  versions: StartVersions;
  constraints: { name: string; sha256: string; size: number }[];
  skills: { name: string; files: FileEntry[] }[];
  files: FileEntry[];
}

export interface PrepareInput {
  root: string;
  destination: string;
  baseDir: string;
  question: { sample: string; prompt: string; generic: boolean };
  constraints: { name: string; file: string }[];
  skill: { name: string; dir: string };
  versions: StartVersions;
}

function digest(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex");
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function inside(root: string, target: string) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// Only the expected project pieces can enter the start; hidden files, caches and build output stay out.
export function allowedProjectPath(rel: string): boolean {
  if (!rel || rel.includes("\\") || rel.includes("\0") || path.isAbsolute(rel)) return false;
  const parts = rel.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.startsWith(".") || part === "node_modules" || part === "dist")) return false;
  if (parts.length === 1) return TOP_FILES.has(parts[0]!) || TOP_DIRS.has(parts[0]!);
  return TOP_DIRS.has(parts[0]!);
}

function collectProject(baseDir: string, rel = "", out: string[] = []): string[] {
  for (const entry of readdirSync(path.join(baseDir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const next = rel ? `${rel}/${entry.name}` : entry.name;
    if (!allowedProjectPath(next)) continue;
    const full = path.join(baseDir, next);
    const info = lstatSync(full);
    if (info.isSymbolicLink()) throw new Error(`起点不允许符号链接：${next}`);
    if (info.isDirectory()) collectProject(baseDir, next, out);
    else if (info.isFile()) out.push(next);
  }
  return out;
}

function collectSkill(dir: string, name: string): string[] {
  const rootInfo = lstatSync(dir);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error(`Skill 目录不可用：${name}`);
  const skillFile = path.join(dir, "SKILL.md");
  const skillInfo = lstatSync(skillFile, { throwIfNoEntry: false });
  if (!skillInfo?.isFile() || skillInfo.isSymbolicLink()) throw new Error(`Skill 缺少 SKILL.md：${name}`);
  const files = ["SKILL.md"];
  const visit = (rel: string) => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = `${rel}/${entry.name}`;
      const full = path.join(dir, next);
      const info = lstatSync(full);
      if (info.isSymbolicLink()) throw new Error(`Skill 资源不允许符号链接：${next}`);
      if (info.isDirectory()) visit(next);
      else if (info.isFile()) files.push(next);
    }
  };
  for (const sub of SKILL_DIRS) {
    const info = lstatSync(path.join(dir, sub), { throwIfNoEntry: false });
    if (info?.isSymbolicLink()) throw new Error(`Skill 资源不允许符号链接：${sub}`);
    if (info?.isDirectory()) visit(sub);
  }
  return files.sort();
}

function validateVersions(versions: StartVersions) {
  const filled = [versions.image, versions.pi, versions.mobile, versions.checks, versions.model.id, versions.model.thinking];
  if (filled.some((value) => typeof value !== "string" || !value.trim())) throw new Error("起点缺少版本字段");
  if (versions.model.provider !== "intranet") throw new Error("实验只允许内网 intranet");
  if (!Array.isArray(versions.tools) || !versions.tools.length || versions.tools.some((tool) => typeof tool !== "string" || !tool.trim())) throw new Error("起点缺少工具清单");
}

function freezeQuestion(input: PrepareInput["question"]): FrozenQuestion {
  const sample = labSamples.find((row) => row.id === input.sample);
  if (!sample) throw new Error(`没有这道样例：${input.sample}`);
  if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 4000) throw new Error("题面不能为空且不能超过 4000 字");
  const edited = input.prompt !== sample.prompt;
  if (edited && !input.generic) throw new Error("修改题面后，请确认只做通用检查和人工判断");
  return {
    sample: sample.id, title: sample.title, category: sample.category, level: sample.level, data: sample.data, scope: sample.scope,
    prompt: input.prompt, review: sample.review,
    checkMode: edited || input.generic ? "generic" : "sample",
    check: edited || input.generic ? null : sample.check,
  };
}

function put(start: string, rel: string, data: Buffer) {
  const target = path.join(start, rel);
  const parent = path.dirname(target);
  if (!inside(start, parent)) throw new Error(`冻结文件越界：${rel}`);
  mkdirSync(parent, { recursive: true });
  writeFileSync(target, data, { mode: 0o644 });
  return { path: rel, sha256: digest(data), size: data.length };
}

export function manifestDigest(manifest: Omit<StartManifest, "digest">) {
  return digest(stable(manifest));
}

/** Prepare and freeze a new start point under root; the directory must not exist yet. */
export function prepareStart(input: PrepareInput): { directory: string; manifest: StartManifest } {
  validateVersions(input.versions);
  const question = freezeQuestion(input.question);
  if (!NAME.test(input.skill.name)) throw new Error("Skill 名称不合法");
  if (!inside(input.root, input.destination) || path.resolve(input.destination) === path.resolve(input.root)) throw new Error("起点目录必须在实验根目录内");
  if (existsSync(input.destination)) throw new Error("起点目录已存在，拒绝覆盖");
  const baseDir = path.resolve(input.baseDir);
  const projectFiles = collectProject(baseDir);
  for (const required of REQUIRED_PROJECT) if (!projectFiles.includes(required)) throw new Error(`起点缺少必要文件：${required}`);
  const skillFiles = collectSkill(path.resolve(input.skill.dir), input.skill.name);
  const temp = `${input.destination}.tmp-${process.pid}`;
  if (existsSync(temp)) throw new Error("临时起点目录已存在");
  mkdirSync(input.root, { recursive: true, mode: 0o700 });
  try {
    const files: FileEntry[] = [];
    for (const rel of projectFiles) {
      const entry = put(temp, `workspace/${rel}`, readFileSync(path.join(baseDir, rel)));
      files.push({ ...entry, path: rel });
    }
    const constraints: StartManifest["constraints"] = [];
    const seen = new Set<string>();
    for (const constraint of [...input.constraints].sort((a, b) => a.name.localeCompare(b.name))) {
      if (!NAME.test(constraint.name) || seen.has(constraint.name)) throw new Error(`约束名称不合法或重复：${constraint.name}`);
      seen.add(constraint.name);
      const file = path.resolve(constraint.file);
      const info = lstatSync(file, { throwIfNoEntry: false });
      if (!info?.isFile() || info.isSymbolicLink()) throw new Error(`约束文件不可用：${constraint.name}`);
      const data = readFileSync(file);
      put(temp, `meta/constraints/${constraint.name}`, data);
      constraints.push({ name: constraint.name, sha256: digest(data), size: data.length });
    }
    if (!constraints.length) throw new Error("起点缺少项目约束");
    const skillRoot = path.resolve(input.skill.dir);
    const frozenSkills: FileEntry[] = [];
    for (const rel of skillFiles) {
      const entry = put(temp, `meta/skills/${input.skill.name}/${rel}`, readFileSync(path.join(skillRoot, rel)));
      frozenSkills.push({ ...entry, path: rel });
    }
    put(temp, "meta/question.json", Buffer.from(JSON.stringify(question, null, 2)));
    const versions: StartVersions = { ...input.versions, tools: [...input.versions.tools].sort() };
    put(temp, "meta/versions.json", Buffer.from(JSON.stringify(versions, null, 2)));
    const unsigned: Omit<StartManifest, "digest"> = {
      format: 1, question, versions, constraints,
      skills: [{ name: input.skill.name, files: frozenSkills }],
      files: files.sort((a, b) => a.path.localeCompare(b.path)),
    };
    const manifest: StartManifest = { ...unsigned, digest: manifestDigest(unsigned) };
    put(temp, "manifest.json", Buffer.from(JSON.stringify(manifest, null, 2)));
    renameSync(temp, input.destination);
    return { directory: input.destination, manifest };
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}

function walk(dir: string, rel = "", out: string[] = []): string[] {
  for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const next = rel ? `${rel}/${entry.name}` : entry.name;
    const info = lstatSync(path.join(dir, next));
    if (info.isSymbolicLink()) throw new Error(`起点不允许符号链接：${next}`);
    if (info.isDirectory()) walk(dir, next, out);
    else if (info.isFile()) out.push(next);
  }
  return out;
}

/** Re-read a frozen start from disk and verify every file, version and digest; throws on drift. */
export function verifyStart(directory: string): StartManifest {
  const real = path.resolve(directory);
  const manifestFile = path.join(real, "manifest.json");
  const info = lstatSync(manifestFile, { throwIfNoEntry: false });
  if (!info?.isFile() || info.isSymbolicLink()) throw new Error("起点缺少清单");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as StartManifest;
  if (manifest.format !== 1) throw new Error("起点清单版本不支持");
  validateVersions(manifest.versions);
  const { digest: claimed, ...unsigned } = manifest;
  if (manifestDigest(unsigned) !== claimed) throw new Error("起点清单摘要不一致");
  const expected = new Map<string, FileEntry>();
  for (const entry of manifest.files) expected.set(`workspace/${entry.path}`, entry);
  for (const entry of manifest.skills.flatMap((skill) => skill.files.map((file) => ({ ...file, path: `meta/skills/${skill.name}/${file.path}` })))) expected.set(entry.path, entry);
  const constraints = new Set<string>();
  for (const row of manifest.constraints) {
    const target = `meta/constraints/${row.name}`;
    const info = lstatSync(path.join(real, target), { throwIfNoEntry: false });
    if (!info?.isFile() || info.isSymbolicLink()) throw new Error(`约束文件缺失：${row.name}`);
    const data = readFileSync(path.join(real, target));
    if (digest(data) !== row.sha256 || data.length !== row.size) throw new Error(`约束内容不一致：${row.name}`);
    constraints.add(target);
  }
  const actual = walk(real).filter((rel) => rel !== "manifest.json").sort();
  const declared = [...expected.keys(), ...constraints, "meta/question.json", "meta/versions.json"].sort();
  if (actual.length !== declared.length || actual.some((rel, index) => rel !== declared[index])) throw new Error("起点文件集合与清单不一致");
  for (const [rel, entry] of expected) {
    if (!expected.has(rel)) continue;
    const info = lstatSync(path.join(real, rel), { throwIfNoEntry: false });
    if (!info?.isFile() || info.isSymbolicLink()) throw new Error(`起点文件缺失：${entry.path}`);
    const data = readFileSync(path.join(real, rel));
    if (digest(data) !== entry.sha256 || data.length !== entry.size) throw new Error(`起点内容已变化：${rel}`);
  }
  const savedQuestion = JSON.parse(readFileSync(path.join(real, "meta/question.json"), "utf8"));
  if (stable(savedQuestion) !== stable(manifest.question)) throw new Error("题面记录不一致");
  const savedVersions = JSON.parse(readFileSync(path.join(real, "meta/versions.json"), "utf8"));
  if (stable(savedVersions) !== stable(manifest.versions)) throw new Error("版本记录不一致");
  return manifest;
}
