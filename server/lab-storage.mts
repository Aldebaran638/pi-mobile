// Lab library storage accounting and confirmed cleanup. Shared trial artifacts referenced by another
// batch (as its own result or as copy provenance) are kept and reported instead of being deleted.
import fs from "node:fs";
import path from "node:path";

export interface LabStorage {
  totalBytes: number;
  batches: { count: number; bytes: number };
  trials: { count: number; bytes: number; frozenBytes: number };
  otherBytes: number;
}

function walkFiles(root: string, rel = "", out: { rel: string; size: number }[] = []) {
  const dir = rel ? path.join(root, rel) : root;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const next = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkFiles(root, next, out);
    else if (entry.isFile()) {
      try { out.push({ rel: next, size: fs.lstatSync(path.join(root, next)).size }); } catch { /* Skip vanished file. */ }
    }
  }
  return out;
}

export function labStorageUsage(labRoot: string): LabStorage {
  const storage: LabStorage = { totalBytes: 0, batches: { count: 0, bytes: 0 }, trials: { count: 0, bytes: 0, frozenBytes: 0 }, otherBytes: 0 };
  if (!fs.existsSync(labRoot)) return storage;
  for (const file of walkFiles(labRoot)) {
    storage.totalBytes += file.size;
    if (file.rel.startsWith("library/batches/")) storage.batches.bytes += file.size;
    else if (file.rel.startsWith("library/trials/")) {
      storage.trials.bytes += file.size;
      if (file.rel.includes("/frozen/")) storage.trials.frozenBytes += file.size;
    } else storage.otherBytes += file.size;
    if (/^library\/batches\/[^/]+\.json$/.test(file.rel)) storage.batches.count++;
    if (/^library\/trials\/[^/]+\.json$/.test(file.rel)) storage.trials.count++;
  }
  return storage;
}

export interface CleanupResult {
  removedBatch: string;
  removedTrials: string[];
  keptShared: string[];
  freedBytes: number;
}

export function cleanupBatchStorage(labRoot: string, batchId: string, options: { confirm: boolean }): CleanupResult {
  if (options.confirm !== true) throw new Error("需要确认清理");
  const batchesDir = path.join(labRoot, "library", "batches");
  const trialsDir = path.join(labRoot, "library", "trials");
  const targetFile = path.join(batchesDir, `${batchId}.json`);
  if (!fs.existsSync(targetFile)) throw new Error(`找不到批次：${batchId}`);
  let target: { activeAttempt?: string; attempts?: { trialId?: string }[] };
  try { target = JSON.parse(fs.readFileSync(targetFile, "utf8")) as typeof target; } catch { throw new Error("批次记录损坏，无法清理"); }
  if (target.activeAttempt) throw new Error("批次还有未完成的尝试，不能清理");
  const referenced = new Set<string>();
  if (fs.existsSync(batchesDir)) {
    for (const name of fs.readdirSync(batchesDir)) {
      if (!name.endsWith(".json") || name === `${batchId}.json`) continue;
      try {
        const other = JSON.parse(fs.readFileSync(path.join(batchesDir, name), "utf8")) as { attempts?: { trialId?: string; sourceAttemptId?: string }[] };
        for (const attempt of other.attempts ?? []) {
          if (attempt.trialId) referenced.add(attempt.trialId);
          if (attempt.sourceAttemptId) referenced.add(attempt.sourceAttemptId);
        }
      } catch { /* Ignore a damaged unrelated batch record. */ }
    }
  }
  const before = labStorageUsage(labRoot);
  const removedTrials: string[] = [];
  const keptShared: string[] = [];
  const own = new Set<string>();
  for (const attempt of target.attempts ?? []) if (attempt.trialId) own.add(attempt.trialId);
  for (const trialId of own) {
    if (referenced.has(trialId)) { keptShared.push(trialId); continue; }
    const record = path.join(trialsDir, `${trialId}.json`);
    const dir = path.join(trialsDir, trialId);
    let removed = false;
    if (fs.existsSync(record)) { fs.rmSync(record, { force: true }); removed = true; }
    if (fs.existsSync(dir)) { fs.rmSync(dir, { recursive: true, force: true }); removed = true; }
    if (removed) removedTrials.push(trialId);
  }
  fs.rmSync(targetFile, { force: true });
  const after = labStorageUsage(labRoot);
  return { removedBatch: batchId, removedTrials, keptShared, freedBytes: Math.max(0, before.totalBytes - after.totalBytes) };
}
