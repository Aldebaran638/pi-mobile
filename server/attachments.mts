// Explicit deliveries: only `file:` links in a message count. Prose paths and code stay ordinary work.
import { createHash } from "node:crypto";
import path from "node:path";

export interface DeliveryRef {
	/** Path exactly as written in the message; relative paths resolve against the environment's workspace. */
	path: string;
	label: string;
	kind: "image" | "file";
}

export interface DeliveryRecord extends DeliveryRef {
	absolute: string;
	size: number;
	sha256: string;
	mime: string;
}

const MIME: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".svg": "image/svg+xml",
	".bmp": "image/bmp",
	".pdf": "application/pdf",
	".json": "application/json",
	".txt": "text/plain",
	".md": "text/markdown",
	".csv": "text/csv",
	".zip": "application/zip",
	".html": "text/html",
};

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

/** Markdown image then link; the label is the alt text or link text. */
const LINKS = /!?\[([^\]]*)\]\(\s*file:([^)\s]+)\s*\)/g;

/**
 * Collect the explicit deliveries of one message. Repeated paths collapse to one entry, and anything
 * that is not a `file:` link (http links, bare paths, code blocks) is ignored by design.
 */
export function collectDeliveries(markdown: string): DeliveryRef[] {
	const seen = new Set<string>();
	const deliveries: DeliveryRef[] = [];
	// A link inside code is documentation, not a delivery.
	const prose = markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");
	for (const match of prose.matchAll(LINKS)) {
		const [raw, label, target] = match;
		const written = target?.trim();
		if (!written) continue;
		const kind = raw.startsWith("!") || IMAGE.test(written) ? "image" : "file";
		const key = `${kind}:${written}`;
		if (seen.has(key)) continue;
		seen.add(key);
		deliveries.push({ path: written, label: label?.trim() || path.basename(written), kind });
	}
	return deliveries;
}

/** Read one delivery from the environment that produced it and identify its content. */
export async function readDelivery(
	ref: DeliveryRef,
	workspace: string,
	read: (absolutePath: string) => Promise<Buffer | undefined>,
): Promise<DeliveryRecord | undefined> {
	const absolute = path.resolve(workspace, ref.path);
	const data = await read(absolute);
	if (!data) return undefined;
	return {
		...ref,
		absolute,
		size: data.byteLength,
		sha256: createHash("sha256").update(data).digest("hex"),
		mime: MIME[path.extname(absolute).toLowerCase()] ?? "application/octet-stream",
	};
}

/** Collapse a record to what a message index needs, without the content itself. */
export function deliverySummary(record: DeliveryRecord): { path: string; kind: string; size: number; sha256: string; mime: string } {
	return { path: record.path, kind: record.kind, size: record.size, sha256: record.sha256, mime: record.mime };
}