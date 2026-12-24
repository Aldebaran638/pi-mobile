// Immutable delivery copies live outside any workspace: content-addressed blobs plus one index line each.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface StoredDelivery {
	messageId: string;
	sessionFile: string;
	environment: "host" | "container";
	path: string;
	kind: "image" | "file";
	size: number;
	sha256: string;
	mime: string;
	createdAt: string;
}

/** Content-addressed store: the same bytes are written once, different versions of one path stay apart. */
export class DeliveryStore {
	private readonly root: string;

	constructor(root: string) {
		this.root = root;
	}

	private blobPath(sha256: string): string {
		// Two characters of fan-out keep directories small; the rest is the content address.
		return path.join(this.root, "blobs", sha256.slice(0, 2), sha256);
	}

	private get indexPath(): string {
		return path.join(this.root, "index.jsonl");
	}

	/** Save one delivery's bytes and index line. Identical content is stored once. */
	save(data: Buffer, meta: Omit<StoredDelivery, "sha256" | "size" | "createdAt">): StoredDelivery {
		const sha256 = createHash("sha256").update(data).digest("hex");
		const blob = this.blobPath(sha256);
		if (!fs.existsSync(blob)) {
			fs.mkdirSync(path.dirname(blob), { recursive: true });
			// A partial write must never become a readable "delivered" copy.
			const temporary = `${blob}.${process.pid}.tmp`;
			fs.writeFileSync(temporary, data, { mode: 0o600 });
			fs.renameSync(temporary, blob);
		}
		const record: StoredDelivery = { ...meta, size: data.byteLength, sha256, createdAt: new Date().toISOString() };
		fs.mkdirSync(this.root, { recursive: true });
		fs.appendFileSync(this.indexPath, `${JSON.stringify(record)}\n`);
		return record;
	}

	/** The stored bytes for one digest, or undefined when it was never saved. */
	blob(sha256: string): Buffer | undefined {
		if (!/^[0-9a-f]{64}$/.test(sha256)) return undefined;
		try {
			return fs.readFileSync(this.blobPath(sha256));
		} catch {
			return undefined;
		}
	}

	/** Index lines, oldest first; filtered by message when asked. */
	list(filter: { messageId?: string; sessionFile?: string } = {}): StoredDelivery[] {
		let raw: string;
		try {
			raw = fs.readFileSync(this.indexPath, "utf8");
		} catch {
			return [];
		}
		const records: StoredDelivery[] = [];
		for (const line of raw.split("\n")) {
			if (!line.trim()) continue;
			try {
				const record = JSON.parse(line) as StoredDelivery;
				if (filter.messageId && record.messageId !== filter.messageId) continue;
				if (filter.sessionFile && record.sessionFile !== filter.sessionFile) continue;
				records.push(record);
			} catch {
				// A corrupt line is skipped; the rest of the index stays readable.
			}
		}
		return records;
	}
}