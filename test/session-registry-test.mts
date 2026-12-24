// The session registry survives a restart and never resurrects a damaged or foreign record.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SessionRegistry } from "../server/sessions/session-registry.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-registry-"));
const fake = (file: string, cwd = "/work") => ({
  sessionFile: file,
  sessionId: `id-${path.basename(file)}`,
  sessionManager: { getCwd: () => cwd, getLeafId: () => "leaf-1" },
});
try {
  const first = new SessionRegistry(root, "/work/project", 4781);
  assert.deepEqual(first.list(), [], "a missing registry starts empty");
  first.record(fake("/s/a.jsonl"), "generating");
  first.record(fake("/s/b.jsonl", "/other"), "idle");
  const file = path.join(root, "sessions", path.basename(fs.readdirSync(path.join(root, "sessions"))[0]));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, "the registry is private");

  const reopened = new SessionRegistry(root, "/work/project", 4781);
  const records = reopened.list();
  assert.equal(records.length, 2, "both sessions survive a restart");
  assert.equal(records[0].file, "/s/b.jsonl", "the most recent session is first");
  assert.equal(records.find((row) => row.file === "/s/a.jsonl")?.phase, "generating");
  assert.equal(records.find((row) => row.file === "/s/a.jsonl")?.leaf, "leaf-1");

  reopened.remove("/s/a.jsonl");
  assert.deepEqual(new SessionRegistry(root, "/work/project", 4781).list().map((row) => row.file), ["/s/b.jsonl"]);

  fs.writeFileSync(file, "{ broken");
  assert.deepEqual(new SessionRegistry(root, "/work/project", 4781).list(), [], "a damaged registry is ignored");
  fs.writeFileSync(file, JSON.stringify({ version: 1, sessions: [{ file: 1 }, null, { file: "/s/c.jsonl" }] }));
  assert.deepEqual(new SessionRegistry(root, "/work/project", 4781).list(), [], "records without a cwd are dropped");

  const other = new SessionRegistry(root, "/work/project", 4782);
  assert.deepEqual(other.list(), [], "another port has its own registry");
  const otherWorkspace = new SessionRegistry(root, "/work/other", 4781);
  assert.deepEqual(otherWorkspace.list(), [], "another workspace has its own registry");
  console.log("PASS registry keeps open sessions per workspace and port, privately, and ignores damage");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
