// Message-level delivery index: what a message handed over, read from that message's own environment.
import { collectDeliveries, type DeliveryRecord, deliverySummary, readDelivery } from "./attachments.mts";

export const DELIVERY_ENTRY = "mobile-delivery";

export interface DeliveryIndexData {
	messageId: string;
	environment: "host" | "container";
	deliveries: { path: string; kind: string; size: number; sha256: string; mime: string }[];
}

export interface RecordOptions {
	markdown: string;
	messageId: string;
	environment: "host" | "container";
	workspace: string;
	/** Reads one absolute path from the message's environment; undefined when it does not exist. */
	read: (absolutePath: string) => Promise<Buffer | undefined>;
	/** Appends the index entry to the session record. */
	write: (data: DeliveryIndexData) => void;
	/** Stores an immutable copy next to the index; the same record is what the phone opens later. */
	persist?: (record: DeliveryRecord, data: Buffer) => void;
}

/**
 * Identify the explicit deliveries of one message and record their identity. Nothing is copied here;
 * missing files are skipped, so the index never claims a delivery that cannot be opened.
 */
export async function recordDeliveries(options: RecordOptions): Promise<DeliveryRecord[]> {
	const refs = collectDeliveries(options.markdown);
	if (!refs.length) return [];
	const records: DeliveryRecord[] = [];
	for (const ref of refs) {
		const record = await readDelivery(ref, options.workspace, options.read);
		if (!record) continue;
		records.push(record);
		if (options.persist) {
			// Read once more for the copy: the index keeps identity, the blob keeps bytes.
			const data = await options.read(record.absolute);
			if (data) options.persist(record, data);
		}
	}
	if (!records.length) return [];
	options.write({
		messageId: options.messageId,
		environment: options.environment,
		deliveries: records.map(deliverySummary),
	});
	return records;
}

/** The plain text of an assistant message, which is where delivery links live. */
export function messageText(message: { content?: { type?: string; text?: string }[] }): string {
	return (message.content ?? []).filter(part => part.type === "text").map(part => part.text ?? "").join("\n");
}