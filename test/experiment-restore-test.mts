// Verify the savepoint restore: the store keeps identical bytes once; verifySavepoint reports a gap for
// a missing or mismatched file and never falls back; restoreSavepoint writes an independent, writable
// copy into a fresh directory and restores nothing when a gap exists; a pre-existing target is refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { SavepointStore, verifySavepoint, restoreSavepoint } from "../server/experiment-restore.mts";
import type { SavepointWorkspace } from "../server/experiment-savepoint.mts";

function hash(data: Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

// Identical content is stored once: two files with the same bytes share one blob.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-store-"));
	const store = new SavepointStore(root);
	const a = store.save("a.txt", Buffer.from("same"));
	const b = store.save("b.txt", Buffer.from("same"));
	assert.equal(a, b, "identical content has one content address");
	assert.equal(fs.readdirSync(path.join(root, "blobs", a.slice(0, 2))).filter((f) => f === a).length, 1, "one blob on disk");
	fs.rmSync(root, { recursive: true, force: true });
}

// verifySavepoint is complete when every recorded file is present and matches; a gap otherwise.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-verify-"));
	const store = new SavepointStore(root);
	const okHash = hash(Buffer.from("content"));
	store.save("ok.txt", Buffer.from("content"));
	const ws: SavepointWorkspace = { cwd: "/tmp/x", files: [
		{ rel: "ok.txt", size: 7, sha256: okHash },
		{ rel: "absent.txt", size: 1, sha256: hash(Buffer.from("never stored")) },
	] };
	const v = verifySavepoint(ws, store);
	assert.equal(v.complete, false, "a missing file makes the savepoint incomplete");
	assert.deepEqual(v.gaps, [{ rel: "absent.txt", reason: "missing" }], "the gap is reported, not hidden");
	fs.rmSync(root, { recursive: true, force: true });
}

// A blob whose content differs from its own address is a corrupt store; verify reports a mismatch and restore takes nothing.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-mismatch-"));
	const store = new SavepointStore(root);
	const recordedHash = hash(Buffer.from("other bytes"));
	// Corrupt the store: place a blob at the recorded address whose content hashes to something else.
	const blobDir = path.join(root, "blobs", recordedHash.slice(0, 2));
	fs.mkdirSync(blobDir, { recursive: true });
	fs.writeFileSync(path.join(blobDir, recordedHash), Buffer.from("real bytes"));
	const ws: SavepointWorkspace = { cwd: "/tmp/x", files: [
		{ rel: "file.txt", size: 10, sha256: recordedHash },
	] };
	const target = path.join(root, "restore");
	const result = restoreSavepoint(ws, store, target);
	assert.equal(result.restored.length, 0, "a mismatched savepoint restores nothing");
	assert.deepEqual(result.gaps, [{ rel: "file.txt", reason: "mismatch" }], "the mismatch is reported");
	assert.equal(fs.existsSync(target), false, "no partial copy is left behind");
	fs.rmSync(root, { recursive: true, force: true });
}

// A complete savepoint restores into a fresh, independent, writable directory.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-restore-"));
	const store = new SavepointStore(root);
	const src = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-src-"));
	fs.mkdirSync(path.join(src, "sub"), { recursive: true });
	fs.writeFileSync(path.join(src, "main.txt"), "main content");
	fs.writeFileSync(path.join(src, "sub", "nested.txt"), "nested content");
	const mainHash = hash(fs.readFileSync(path.join(src, "main.txt")));
	const nestedHash = hash(fs.readFileSync(path.join(src, "sub", "nested.txt")));
	store.save("main.txt", fs.readFileSync(path.join(src, "main.txt")));
	store.save("sub/nested.txt", fs.readFileSync(path.join(src, "sub", "nested.txt")));
	const ws: SavepointWorkspace = { cwd: src, files: [
		{ rel: "main.txt", size: 12, sha256: mainHash },
		{ rel: "sub/nested.txt", size: 14, sha256: nestedHash },
	] };
	const target = path.join(root, "copy");
	const result = restoreSavepoint(ws, store, target);
	assert.deepEqual(result.restored, ["main.txt", "sub/nested.txt"], "every file is restored");
	assert.equal(fs.readFileSync(path.join(target, "main.txt"), "utf8"), "main content", "the restored content matches the recorded bytes");
	assert.equal(fs.readFileSync(path.join(target, "sub", "nested.txt"), "utf8"), "nested content");
	// The copy is independent and writable: changing it does not touch the store or the source.
	fs.writeFileSync(path.join(target, "main.txt"), "changed in the copy");
	assert.equal(fs.readFileSync(path.join(src, "main.txt"), "utf8"), "main content", "the source is untouched");
	assert.equal(hash(fs.readFileSync(path.join(target, "main.txt"))), hash(Buffer.from("changed in the copy")), "the copy holds its own bytes");
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(src, { recursive: true, force: true });
}

// A pre-existing restore target is refused, so an existing copy is never overwritten.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-target-"));
	const store = new SavepointStore(root);
	const h = hash(Buffer.from("x"));
	store.save("a.txt", Buffer.from("x"));
	const ws: SavepointWorkspace = { cwd: "/tmp/x", files: [{ rel: "a.txt", size: 1, sha256: h }] };
	const target = path.join(root, "copy");
	fs.mkdirSync(target);
	assert.throws(() => restoreSavepoint(ws, store, target), /恢复目标已存在/, "a pre-existing target is refused");
	fs.rmSync(root, { recursive: true, force: true });
}

console.log("PASS experiment restore: content dedup, verification gaps, independent writable copy, no silent fallback, existing target refused");
