// Host archive for trial traces: collects the container-side rotating JSONL segments into the lab
// library and reads them back by sequence without touching a container or calling a model.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface TraceSegmentSummary { file: string; events: number; bytes: number; firstSeq?: number; lastSeq?: number }
export interface TraceIndex {
  format: 1;
  trialId: string;
  batchId: string;
  owner: string;
  startDigest: string;
  sample: string;
  repeatIndex: number;
  collectedAt: string;
  events: number;
  firstSeq?: number;
  lastSeq?: number;
  gaps: number[];
  duplicateSeqs: number[];
  truncated: boolean;
  segments: TraceSegmentSummary[];
  error?: string;
}

export interface TraceEvent { seq: number; at: number; type: string; source?: string; [key: string]: unknown }

function traceDir(labRoot: string, trialId: string) {
  return path.join(labRoot, "library", "trials", trialId, "trace");
}

/** Copy the container's trace segments into the host library and index them by sequence. */
export function collectTrialTrace(
  labRoot: string,
  trialId: string,
  containerName: string,
  association: { batchId: string; owner: string; startDigest: string; sample: string; repeatIndex: number },
): { index: TraceIndex; directory?: string } {
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  const finalDir = traceDir(labRoot, trialId);
  const tempDir = path.join(trialDir, `trace.tmp-${randomUUID()}`);
  const now = new Date().toISOString();
  const emptyIndex = (error: string): TraceIndex => ({
    format: 1, trialId, ...association, collectedAt: now, events: 0, gaps: [], duplicateSeqs: [], truncated: false, segments: [], error,
  });
  try {
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    const copy = spawnSync("docker", ["cp", `${containerName}:/tmp/lab-trace/.`, tempDir], { encoding: "utf8", timeout: 20_000 });
    if (copy.status !== 0) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      return { index: emptyIndex((copy.stderr || copy.stdout || "容器内没有 trace 目录").trim().slice(0, 240)) };
    }
    const names = fs.readdirSync(tempDir).filter((name) => /^segment-\d+\.jsonl$/.test(name)).sort();
    const events: TraceEvent[] = [];
    const segments: TraceSegmentSummary[] = [];
    for (const file of names) {
      const full = path.join(tempDir, file);
      const raw = fs.readFileSync(full, "utf8");
      let count = 0;
      let firstSeq: number | undefined;
      let lastSeq: number | undefined;
      for (const line of raw.split("\n")) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as TraceEvent;
          if (typeof event?.seq !== "number") continue;
          events.push(event);
          count++;
          if (firstSeq === undefined) firstSeq = event.seq;
          lastSeq = event.seq;
        } catch { /* Torn line: keep the others and let sequence gaps show it. */ }
      }
      segments.push({ file, events: count, bytes: fs.statSync(full).size, ...(firstSeq !== undefined ? { firstSeq } : {}), ...(lastSeq !== undefined ? { lastSeq } : {}) });
    }
    const seqs = events.map((event) => event.seq).sort((a, b) => a - b);
    const duplicates = new Set<number>();
    for (let i = 1; i < seqs.length; i++) if (seqs[i] === seqs[i - 1]) duplicates.add(seqs[i]!);
    const unique = [...new Set(seqs)];
    const missing: number[] = [];
    if (unique.length >= 2) {
      for (let i = 1; i < unique.length; i++) {
        for (let next = unique[i - 1]! + 1; next < unique[i]!; next++) {
          if (missing.length >= 100) break;
          missing.push(next);
        }
      }
    }
    const index: TraceIndex = {
      format: 1, trialId, ...association, collectedAt: now,
      events: events.length,
      ...(unique.length ? { firstSeq: unique[0], lastSeq: unique.at(-1) } : {}),
      gaps: missing, duplicateSeqs: [...duplicates].slice(0, 100), truncated: missing.length >= 100, segments,
    };
    fs.mkdirSync(trialDir, { recursive: true, mode: 0o700 });
    if (fs.existsSync(finalDir)) fs.rmSync(finalDir, { recursive: true, force: true });
    fs.renameSync(tempDir, finalDir);
    fs.writeFileSync(path.join(trialDir, "trace-index.json"), JSON.stringify(index, null, 2), { mode: 0o600 });
    return { index, directory: finalDir };
  } catch (error) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    return { index: emptyIndex(error instanceof Error ? error.message : String(error)) };
  }
}

export function readTrialTrace(labRoot: string, trialId: string, options: { afterSeq?: number; limit?: number } = {}) {
  const indexFile = path.join(labRoot, "library", "trials", trialId, "trace-index.json");
  if (!fs.existsSync(indexFile)) return { error: "这次试做没有已保存的轨迹", events: [] as TraceEvent[], total: 0 };
  const index = JSON.parse(fs.readFileSync(indexFile, "utf8")) as TraceIndex;
  const dir = traceDir(labRoot, trialId);
  const all: TraceEvent[] = [];
  const seenSeq = new Set<number>();
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir).filter((name) => /^segment-\d+\.jsonl$/.test(name)).sort()) {
      for (const line of fs.readFileSync(path.join(dir, file), "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as TraceEvent;
          if (typeof event?.seq !== "number" || seenSeq.has(event.seq)) continue;
          seenSeq.add(event.seq);
          all.push(event);
        } catch { /* Keep the rest of the archive readable. */ }
      }
    }
  }
  all.sort((a, b) => a.seq - b.seq);
  const afterSeq = Math.max(0, Math.floor(options.afterSeq ?? 0));
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 100)));
  const filtered = all.filter((event) => event.seq > afterSeq);
  const page = filtered.slice(0, limit);
  return {
    indexPath: indexFile,
    index,
    events: page,
    total: all.length,
    returned: page.length,
    ...(page.length < filtered.length ? { nextAfterSeq: page.at(-1)?.seq } : {}),
  };
}
