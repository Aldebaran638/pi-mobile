// The savepoint restore: store a workspace's files content-addressed (identical bytes stored once),
// verify a savepoint is complete before restoring it, and restore it into a fresh, independent,
// writable directory. Verification checks that every file the savepoint records is present in the
// store and its content hash matches; a missing or mismatched file is reported, never silently
// replaced by a file from the current project or the host. The restore writes into a brand-new
// directory, so a copy never shares files with the original or with any other copy.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SavepointWorkspace } from "./experiment-savepoint.mts";

/** A file that could not be restored, with the reason. */
export interface RestoreGap {
	rel: string;
	reason: "missing" | "mismatch";
}

/** The result of checking a savepoint's workspace against the store before a restore. */
export interface RestoreVerification {
	complete: boolean;
	gaps: RestoreGap[];
}

/**
 * Content-addressed store for savepoint workspace files. The same bytes are written once; a file is
 * addressed by its sha256, so two scenes sharing a file share one blob.
 */
export class SavepointStore {
	private readonly root: string;

	constructor(root: string) {
		this.root = root;
	}

	private blobPath(sha256: string): string {
		return path.join(this.root, "blobs", sha256.slice(0, 2), sha256);
	}

	/** Store one file's bytes under its content hash; identical content is stored once. */
	save(rel: string, data: Buffer): string {
		const sha256 = createHash("sha256").update(data).digest("hex");
		const blob = this.blobPath(sha256);
		if (!fs.existsSync(blob)) {
			fs.mkdirSync(path.dirname(blob), { recursive: true });
			const temporary = `${blob}.${process.pid}.tmp`;
			fs.writeFileSync(temporary, data);
			fs.renameSync(temporary, blob);
		}
		void rel; // the address is the content; the path is the caller's concern
		return sha256;
	}

	has(sha256: string): boolean {
		return fs.existsSync(this.blobPath(sha256));
	}

	read(sha256: string): Buffer {
		return fs.readFileSync(this.blobPath(sha256));
	}
}

/**
 * Check that every file in the workspace is present in the store and its content hash matches the
 * recorded one. A file whose blob is absent is "missing"; a blob whose content differs from the
 * recorded hash is a "mismatch". Neither is a reason to fall back to another source.
 */
export function verifySavepoint(workspace: SavepointWorkspace, store: SavepointStore): RestoreVerification {
	const gaps: RestoreGap[] = [];
	for (const file of workspace.files) {
		if (!store.has(file.sha256)) {
			gaps.push({ rel: file.rel, reason: "missing" });
		} else {
			const actual = createHash("sha256").update(store.read(file.sha256)).digest("hex");
			if (actual !== file.sha256) gaps.push({ rel: file.rel, reason: "mismatch" });
		}
	}
	gaps.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
	return { complete: gaps.length === 0, gaps };
}

/**
 * Restore a savepoint's workspace into a fresh, independent, writable directory. The target must not
 * exist yet; the restore writes every file from the store by its recorded path. If any file is missing
 * or mismatched, the restore reports the gaps and restores nothing, so a partial or wrong scene is
 * never presented as the original.
 */
export function restoreSavepoint(workspace: SavepointWorkspace, store: SavepointStore, targetDir: string): { restored: string[]; gaps: RestoreGap[] } {
	const verification = verifySavepoint(workspace, store);
	if (!verification.complete) return { restored: [], gaps: verification.gaps };
	if (fs.existsSync(targetDir)) throw new Error("恢复目标已存在，拒绝覆盖独立副本");
	const restored: string[] = [];
	for (const file of workspace.files) {
		const dest = path.join(targetDir, file.rel);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, store.read(file.sha256));
		restored.push(file.rel);
	}
	restored.sort();
	return { restored, gaps: [] };
}
