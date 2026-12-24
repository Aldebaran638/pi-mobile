// Extracts a trial's frozen deliverables into the lab's own content-addressed archive: source diff,
// build artifacts, logs and screenshots. Every frozen path, link, size and hash is re-validated first;
// nothing is written to the chat delivery store or any session.
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { verifyStart } from "./lab-start.mts";

const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".txt": "text/plain", ".md": "text/markdown", ".log": "text/plain",
};
const MAX_PATCH_CHARS = 200_000;

export interface ArtifactFile { path: string; sha256: string; size: number; mimeType: string }
export interface SourceDiffFile { path: string; status: "added" | "modified" | "deleted"; beforeSha256?: string; afterSha256?: string; linesAdded: number; linesRemoved: number }
export interface TrialArtifacts {
  format: 1;
  trialId: string;
  batchId?: string;
  frozenDigest: string;
  extractedAt: string;
  validatedFiles: number;
  sourceDiff: {
    files: SourceDiffFile[];
    patchSha256?: string;
    patchSize?: number;
    patchTruncated: boolean;
    error?: string;
  };
  artifacts: ArtifactFile[];
  screenshots: ArtifactFile[];
  logs: ArtifactFile[];
  totals: { files: number; bytes: number; blobs: number };
}

interface FrozenManifestFile { path: string; sha256: string; size: number }
interface FrozenManifest { format?: number; files?: FrozenManifestFile[]; digest?: string }

function sha256(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex");
}

function safeRelative(rel: unknown): string {
  if (typeof rel !== "string" || !rel || rel.length > 300 || rel.includes("\\") || rel.includes("\0")) throw new Error("冻结路径不合法");
  if (path.posix.isAbsolute(rel) || /[\x00-\x1f]/.test(rel)) throw new Error(`冻结路径不合法：${rel}`);
  const parts = rel.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) throw new Error(`冻结路径越界：${rel}`);
  if (path.posix.normalize(rel) !== rel) throw new Error(`冻结路径不是规范形式：${rel}`);
  return rel;
}

function mimeOf(file: string) {
  return MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

function blobPath(labRoot: string, digest: string) {
  return path.join(labRoot, "library", "artifacts", "blobs", digest.slice(0, 2), digest);
}

function storeBlob(labRoot: string, data: Buffer): string {
  const digest = sha256(data);
  const target = blobPath(labRoot, digest);
  if (fs.existsSync(target)) {
    const existing = fs.readFileSync(target);
    if (sha256(existing) !== digest || existing.length !== data.length) throw new Error(`成品库文件校验失败：${digest.slice(0, 12)}`);
    return digest;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = `${target}.tmp-${randomUUID()}`;
  fs.writeFileSync(temp, data, { mode: 0o600 });
  fs.renameSync(temp, target);
  return digest;
}

function collectFrozen(frozenDir: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const walk = (rel = "") => {
    const dir = rel ? path.join(frozenDir, rel) : frozenDir;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      const safe = safeRelative(next);
      const full = path.join(frozenDir, safe);
      const info = fs.lstatSync(full);
      if (info.isSymbolicLink()) throw new Error(`冻结快照包含符号链接：${safe}`);
      if (info.isDirectory()) { walk(safe); continue; }
      if (!info.isFile()) throw new Error(`冻结快照包含非常规文件：${safe}`);
      files.set(safe, fs.readFileSync(full));
    }
  };
  walk();
  return files;
}

function validateFrozen(labRoot: string, trialId: string, options: { maxFileBytes: number; maxTotalBytes: number }) {
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  const manifestFile = path.join(trialDir, "frozen.json");
  if (!fs.existsSync(manifestFile)) throw new Error("这次试做没有冻结成果");
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as FrozenManifest;
  if (!Array.isArray(manifest.files)) throw new Error("冻结清单格式不对");
  const frozenDir = path.join(trialDir, "frozen");
  if (!fs.existsSync(frozenDir)) throw new Error("找不到冻结目录");
  const disk = collectFrozen(frozenDir);
  const declared = new Map<string, FrozenManifestFile>();
  let total = 0;
  for (const row of manifest.files) {
    const safe = safeRelative(row?.path);
    if (declared.has(safe)) throw new Error(`冻结清单有重复路径：${safe}`);
    if (!Number.isInteger(row.size) || row.size < 0 || typeof row.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(row.sha256)) throw new Error(`冻结清单条目无效：${safe}`);
    if (row.size > options.maxFileBytes) throw new Error(`冻结文件超过大小上限：${safe}（${row.size} 字节）`);
    total += row.size;
    if (total > options.maxTotalBytes) throw new Error("冻结成果超过总大小上限");
    declared.set(safe, row);
  }
  if (disk.size !== declared.size) throw new Error("冻结文件集合与清单不一致");
  for (const [file, data] of disk) {
    const row = declared.get(file);
    if (!row) throw new Error(`冻结快照有清单外文件：${file}`);
    if (data.length !== row.size) throw new Error(`冻结文件大小不一致：${file}`);
    if (sha256(data) !== row.sha256) throw new Error(`冻结内容校验失败：${file}`);
  }
  return { trialDir, frozenDir, manifest, files: disk };
}

function lineDiff(beforeText: string, afterText: string): { added: number; removed: number; lines: string[] } {
  const before = beforeText.split("\n");
  const after = afterText.split("\n");
  if (before.length > 2000 || after.length > 2000 || before.length * after.length > 4_000_000) {
    return { added: after.length, removed: before.length, lines: [...before.map((line) => `-${line}`), ...after.map((line) => `+${line}`)] };
  }
  const dp: number[][] = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      dp[i]![j] = before[i] === after[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const lines: string[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) { lines.push(` ${before[i]}`); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { lines.push(`-${before[i]}`); removed++; i++; }
    else { lines.push(`+${after[j]}`); added++; j++; }
  }
  while (i < before.length) { lines.push(`-${before[i]}`); removed++; i++; }
  while (j < after.length) { lines.push(`+${after[j]}`); added++; j++; }
  return { added, removed, lines };
}

function sourceChanged(rel: string) {
  if (rel.startsWith("dist/") || rel.startsWith(".lab/")) return false;
  if (rel === "AGENTS.md") return false;
  return true;
}

/** Validate and extract one trial's frozen outputs into the lab artifact archive; throws on any drift. */
export function extractTrialArtifacts(
  labRoot: string,
  trialId: string,
  options: { startDirectory?: string; maxFileBytes?: number; maxTotalBytes?: number } = {},
): TrialArtifacts {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trialId)) throw new Error("试做号不合法");
  const limits = { maxFileBytes: options.maxFileBytes ?? 8 * 1024 * 1024, maxTotalBytes: options.maxTotalBytes ?? 64 * 1024 * 1024 };
  const { trialDir, manifest, files } = validateFrozen(labRoot, trialId, limits);
  let batchId: string | undefined;
  let startDirectory = options.startDirectory;
  try {
    const trial = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), "utf8")) as { batchId?: string; env?: { startDirectory?: string } };
    batchId = trial.batchId;
    if (!startDirectory) startDirectory = trial.env?.startDirectory;
  } catch { /* The frozen snapshot is enough when the trial record is absent. */ }

  const artifacts: ArtifactFile[] = [];
  const screenshots: ArtifactFile[] = [];
  const logs: ArtifactFile[] = [];
  const blobs = new Set<string>();
  const store = (rel: string, data: Buffer, bucket: ArtifactFile[]) => {
    const digest = storeBlob(labRoot, data);
    blobs.add(digest);
    bucket.push({ path: rel, sha256: digest, size: data.length, mimeType: mimeOf(rel) });
  };
  for (const [rel, data] of files) {
    if (rel.startsWith("dist/")) store(rel, data, artifacts);
    else if (rel.startsWith(".lab/screenshots/")) store(rel, data, screenshots);
    else if (rel.startsWith(".lab/logs/") || rel.endsWith(".log")) store(rel, data, logs);
  }

  const sourceDiff: TrialArtifacts["sourceDiff"] = { files: [], patchTruncated: false };
  let baseline = new Map<string, string>();
  try {
    const startDir = startDirectory;
    if (!startDir) throw new Error("起点目录未知");
    const startManifest = verifyStart(startDir);
    baseline = new Map(startManifest.files.map((row) => [row.path, row.sha256]));
    let patch = "";
    const pushPatch = (text: string) => {
      if (sourceDiff.patchTruncated) return;
      if (patch.length + text.length > MAX_PATCH_CHARS) {
        patch += text.slice(0, Math.max(0, MAX_PATCH_CHARS - patch.length));
        sourceDiff.patchTruncated = true;
      } else patch += text;
    };
    const before = new Map<string, Buffer>();
    for (const [rel, sha] of baseline) {
      if (!sourceChanged(rel)) continue;
      try { before.set(rel, fs.readFileSync(path.join(startDir, "workspace", rel))); } catch { before.set(rel, Buffer.alloc(0)); }
      void sha;
    }
    const after = new Map<string, Buffer>();
    for (const [rel, data] of files) if (sourceChanged(rel)) after.set(rel, data);
    const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
    for (const rel of paths) {
      if (!sourceChanged(rel)) continue;
      const oldData = before.get(rel);
      const newData = after.get(rel);
      const oldSha = baseline.get(rel) ?? (oldData ? sha256(oldData) : undefined);
      const newSha = newData ? sha256(newData) : undefined;
      if (oldSha === newSha) continue;
      const status = oldData && newData ? "modified" : oldData ? "deleted" : "added";
      let linesAdded = 0;
      let linesRemoved = 0;
      if ((oldData?.length ?? 0) <= 200_000 && (newData?.length ?? 0) <= 200_000) {
        const oldText = oldData?.toString("utf8") ?? "";
        const newText = newData?.toString("utf8") ?? "";
        const diff = lineDiff(oldText, newText);
        linesAdded = diff.added;
        linesRemoved = diff.removed;
        pushPatch(`--- a/${rel}\n+++ b/${rel}\n${diff.lines.join("\n")}\n`);
      } else {
        pushPatch(`--- a/${rel}\n+++ b/${rel}\n[binary or large file changed]\n`);
      }
      sourceDiff.files.push({
        path: rel, status,
        ...(oldSha ? { beforeSha256: oldSha } : {}),
        ...(newSha ? { afterSha256: newSha } : {}),
        linesAdded, linesRemoved,
      });
    }
    if (patch) {
      const patchBuf = Buffer.from(patch, "utf8");
      const digest = storeBlob(labRoot, patchBuf);
      blobs.add(digest);
      sourceDiff.patchSha256 = digest;
      sourceDiff.patchSize = patchBuf.length;
    }
  } catch (error) {
    sourceDiff.error = `起点不可用或损坏：${error instanceof Error ? error.message : String(error)}`;
  }

  const allFiles = [...artifacts, ...screenshots, ...logs];
  const index: TrialArtifacts = {
    format: 1, trialId, ...(batchId ? { batchId } : {}),
    frozenDigest: typeof manifest.digest === "string" ? manifest.digest : sha256(JSON.stringify([...files.entries()].map(([file, data]) => ({ path: file, sha256: sha256(data), size: data.length })))),
    extractedAt: new Date().toISOString(),
    validatedFiles: files.size,
    sourceDiff, artifacts, screenshots, logs,
    totals: { files: allFiles.length + (sourceDiff.patchSha256 ? 1 : 0), bytes: allFiles.reduce((sum, row) => sum + row.size, 0) + (sourceDiff.patchSize ?? 0), blobs: blobs.size },
  };
  const indexFile = path.join(trialDir, "artifacts.json");
  const temp = `${indexFile}.tmp-${randomUUID()}`;
  fs.writeFileSync(temp, JSON.stringify(index, null, 2), { mode: 0o600 });
  fs.renameSync(temp, indexFile);
  return index;
}

export function readArtifactBlob(labRoot: string, digest: string): Buffer {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("成品摘要不合法");
  const file = blobPath(labRoot, digest);
  if (!fs.existsSync(file)) throw new Error("找不到成品内容");
  const data = fs.readFileSync(file);
  if (sha256(data) !== digest) throw new Error("成品内容校验失败");
  return data;
}
