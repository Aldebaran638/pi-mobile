// Phone-facing batch read/mutation helpers for the lab app: a read-only state snapshot for refresh and
// reconnect, rating of ended attempts, copy-rerun with provenance, and confirmed storage cleanup.
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { copyBatch, readBatch, setAttemptRating, type BatchRecord } from "./lab-batch.mts";
import { liveKey, readLiveProgress } from "./lab-live.mts";
import { stopLabTrial } from "./lab-trial.mts";
import { cleanupBatchStorage, labStorageUsage } from "./lab-storage.mts";

export function defaultLabRoot(): string {
  return process.env.PI_MOBILE_LAB_DIR ?? path.join(homedir(), ".pi-mobile", "lab");
}

export function labBatchesState(labRoot: string): { batches: BatchRecord[]; storage: ReturnType<typeof labStorageUsage> } {
  const dir = path.join(labRoot, "library", "batches");
  const batches: BatchRecord[] = [];
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      try {
        const record = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as BatchRecord;
        if (record && typeof record.batchId === "string" && Array.isArray(record.attempts)) batches.push(record);
      } catch { /* A damaged unrelated batch must not blank the list. */ }
    }
  }
  batches.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  for (const batch of batches) {
    for (const attempt of batch.attempts) {
      if (!["preparing", "running", "freezing", "checking"].includes(attempt.phase)) continue;
      const live = readLiveProgress(labRoot, liveKey(batch.batchId, attempt.sample, attempt.repeatIndex));
      if (live) (attempt as BatchRecord["attempts"][number] & { live?: typeof live }).live = live;
    }
  }
  return { batches, storage: labStorageUsage(labRoot) };
}

const TERMINAL = new Set(["done", "failed", "cancelled"]);

export function labBatchAction(labRoot: string, body: Record<string, unknown>): { code: number; body: unknown } {
  const action = typeof body.action === "string" ? body.action : "";
  const batchId = typeof body.batchId === "string" ? body.batchId : "";
  if (!batchId) return { code: 400, body: { error: "缺少批次号" } };
  try {
    if (action === "rate") {
      const attemptId = typeof body.attemptId === "string" ? body.attemptId : "";
      const state = body.state === "rated" || body.state === "unrated" ? body.state : undefined;
      if (!attemptId || !state) return { code: 400, body: { error: "缺少要评价的尝试或状态" } };
      const batch = readBatch(labRoot, batchId);
      const attempt = batch.attempts.find((row) => row.id === attemptId);
      if (!attempt) return { code: 400, body: { error: "找不到这次尝试" } };
      if (!TERMINAL.has(attempt.phase)) return { code: 409, body: { error: "作品还没结束，不能评价" } };
      setAttemptRating(labRoot, batchId, attemptId, { state, ...(typeof body.note === "string" && body.note.trim() ? { note: body.note } : {}) });
      return { code: 200, body: { ...labBatchesState(labRoot), batch: readBatch(labRoot, batchId) } };
    }
    if (action === "copy") {
      const newBatchId = typeof body.newBatchId === "string" && body.newBatchId.trim() ? body.newBatchId : undefined;
      const copied = copyBatch(labRoot, batchId, { ...(newBatchId ? { newBatchId } : {}) });
      return { code: 200, body: { ...labBatchesState(labRoot), batch: copied } };
    }
    if (action === "cleanup") {
      if (body.confirm !== true) return { code: 400, body: { error: "需要确认清理" } };
      const cleanup = cleanupBatchStorage(labRoot, batchId, { confirm: true });
      return { code: 200, body: { ...labBatchesState(labRoot), cleanup } };
    }
    if (action === "stop") {
      if (body.confirm !== true) return { code: 400, body: { error: "需要确认停止" } };
      stopLabTrial(labRoot, batchId);
      return { code: 200, body: { ...labBatchesState(labRoot), batch: readBatch(labRoot, batchId) } };
    }
    return { code: 400, body: { error: "不支持的批次操作" } };
  } catch (error) {
    return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
  }
}
