// Immutable copies: same bytes stored once, different versions of one path kept apart, index readable.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DeliveryStore } from "../server/delivery/delivery-store.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-delivery-store-"));
try {
	const store = new DeliveryStore(dir);
	const meta = { messageId: "m1", sessionFile: "s1", environment: "host" as const, path: "out/chart.png", kind: "image" as const, mime: "image/png" };

	// 1. One save writes the bytes and one index line.
	const first = store.save(Buffer.from("v1-bytes"), meta);
	assert.equal(first.size, 8);
	assert.equal(first.sha256.length, 64);
	assert.deepEqual(store.blob(first.sha256)?.toString(), "v1-bytes");
	assert.equal(store.list().length, 1);
	assert.equal(store.list({ messageId: "m1" }).length, 1);
	assert.equal(store.list({ messageId: "other" }).length, 0);

	// 2. A different version of the same path is kept apart.
	const second = store.save(Buffer.from("v2-bytes-longer"), meta);
	assert.notEqual(second.sha256, first.sha256, "versions keep their own address");
	assert.equal(store.blob(first.sha256)?.toString(), "v1-bytes", "the old version stays readable");
	assert.equal(store.blob(second.sha256)?.toString(), "v2-bytes-longer");
	assert.equal(store.list().length, 2);

	// 3. Identical bytes are stored once but indexed per delivery.
	const filesBefore = fs.readdirSync(path.join(dir, "blobs")).flatMap(sub => fs.readdirSync(path.join(dir, "blobs", sub)));
	store.save(Buffer.from("v1-bytes"), { ...meta, messageId: "m2" });
	const filesAfter = fs.readdirSync(path.join(dir, "blobs")).flatMap(sub => fs.readdirSync(path.join(dir, "blobs", sub)));
	assert.equal(filesAfter.length, filesBefore.length, "identical content does not create a second blob");
	assert.equal(store.list({ messageId: "m2" }).length, 1, "the new message still gets its own index line");

	// 4. Unknown or malformed digests never read arbitrary paths.
	assert.equal(store.blob("0".repeat(64)), undefined);
	assert.equal(store.blob("../etc/passwd"), undefined);
	assert.equal(store.blob("not-a-digest"), undefined);

	// 5. A fresh store on the same directory sees the same records.
	const reopened = new DeliveryStore(dir);
	assert.equal(reopened.list().length, 3);
	assert.deepEqual(reopened.list({ sessionFile: "s1" }).map(item => item.messageId), ["m1", "m1", "m2"]);

	// 6. A corrupt index line is skipped instead of breaking the list.
	fs.appendFileSync(path.join(dir, "index.jsonl"), "{ broken json\n");
	assert.equal(reopened.list().length, 3);

	console.log("PASS delivery store: content addressed, versions apart, index survives reopen");
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);