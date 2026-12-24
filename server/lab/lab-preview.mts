// Opaque, time-limited preview tickets for a trial's static build. A ticket names no trial in its text;
// it only unlocks the artifact files under that trial's dist/ from the lab content-addressed archive.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractTrialArtifacts, readArtifactBlob, type ArtifactFile } from "./lab-artifact.mts";

export class PreviewError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface TicketState { trialId: string; expiresAt: number; entries: Map<string, ArtifactFile> }
const tickets = new Map<string, TicketState>();
const DEFAULT_TTL_MS = 10 * 60 * 1000;

function prune(now: number) {
  for (const [ticket, state] of tickets) if (state.expiresAt <= now) tickets.delete(ticket);
}

function artifactEntries(labRoot: string, trialId: string): Map<string, ArtifactFile> {
  const indexFile = path.join(labRoot, "library", "trials", trialId, "artifacts.json");
  let index: { artifacts?: ArtifactFile[] };
  if (!fs.existsSync(indexFile)) {
    try { index = extractTrialArtifacts(labRoot, trialId); }
    catch (error) { throw new PreviewError(409, `无法预览：${error instanceof Error ? error.message : String(error)}`); }
  } else {
    try { index = JSON.parse(fs.readFileSync(indexFile, "utf8")) as { artifacts?: ArtifactFile[] }; }
    catch { throw new PreviewError(409, "无法预览：作品产物索引损坏"); }
  }
  const entries = new Map<string, ArtifactFile>();
  for (const row of index.artifacts ?? []) if (row.path.startsWith("dist/")) entries.set(row.path, row);
  return entries;
}

export function issueLabPreviewTicket(labRoot: string, trialId: string, options: { ttlMs?: number } = {}): { ticket: string; url: string; expiresAt: string } {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trialId)) throw new PreviewError(400, "试做号不合法");
  const entries = artifactEntries(labRoot, trialId);
  if (!entries.has("dist/index.html")) throw new PreviewError(409, "无法预览：这个作品没有可预览的构建产物");
  const now = Date.now();
  prune(now);
  const ttl = options.ttlMs ?? DEFAULT_TTL_MS;
  const ticket = randomBytes(24).toString("base64url");
  tickets.set(ticket, { trialId, expiresAt: now + ttl, entries });
  return { ticket, url: `/api/apps/lab/preview/${ticket}/index.html`, expiresAt: new Date(now + ttl).toISOString() };
}

/** Resolve one file inside the ticket's own dist/ set; never falls back to another trial or arbitrary path. */
export function resolveLabPreview(labRoot: string, ticket: string, requestPath: string, options: { now?: number } = {}): { data: Buffer; type: string; path: string } {
  const state = tickets.get(ticket);
  const now = options.now ?? Date.now();
  if (!state) throw new PreviewError(404, "预览票据无效");
  if (state.expiresAt <= now) { tickets.delete(ticket); throw new PreviewError(404, "预览票据已过期"); }
  if (requestPath.includes("\0") || requestPath.includes("\\")) throw new PreviewError(400, "预览路径不合法");
  let rel = requestPath.replace(/^\/+/, "");
  if (!rel) rel = "index.html";
  const parts = rel.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) throw new PreviewError(400, "预览路径越界");
  const key = path.posix.normalize(`dist/${rel}`);
  if (!key.startsWith("dist/") || key.includes("../")) throw new PreviewError(400, "预览路径越界");
  const entry = state.entries.get(key);
  if (!entry) throw new PreviewError(404, "这个作品没有该资源");
  let data: Buffer;
  try { data = readArtifactBlob(labRoot, entry.sha256); }
  catch { throw new PreviewError(404, "作品资源不可用"); }
  return { data, type: entry.mimeType, path: key };
}

export function revokeLabPreviewTicket(ticket: string) {
  tickets.delete(ticket);
}
