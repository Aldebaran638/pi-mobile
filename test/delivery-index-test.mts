// The delivery index records identity only: one entry per message, rewritten paths get new digests.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordDeliveries, messageText, type DeliveryIndexData } from "../server/delivery/delivery-index.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-delivery-index-"));
const readLocal = async (absolutePath: string) => {
	try {
		return fs.readFileSync(absolutePath);
	} catch {
		return undefined;
	}
};

try {
	fs.mkdirSync(path.join(dir, "out"), { recursive: true });
	fs.writeFileSync(path.join(dir, "out/chart.png"), "v1");
	fs.writeFileSync(path.join(dir, "note.md"), "hello");

	const writes: DeliveryIndexData[] = [];
	const write = (data: DeliveryIndexData) => writes.push(data);

	// 1. One message with an image and a file produces one entry holding both.
	const first = await recordDeliveries({
		markdown: "图 ![chart](file:out/chart.png) 和 [note](file:note.md)",
		messageId: "m1",
		environment: "host",
		workspace: dir,
		read: readLocal,
		write,
	});
	assert.equal(first.length, 2);
	assert.equal(writes.length, 1, "one index entry per message");
	assert.equal(writes[0]?.environment, "host");
	assert.deepEqual(writes[0]?.deliveries.map(item => item.path), ["out/chart.png", "note.md"]);
	assert.equal(writes[0]?.deliveries[0]?.size, 2);
	assert.equal(writes[0]?.deliveries[0]?.mime, "image/png");

	// 2. A message without file: links records nothing.
	const before = writes.length;
	await recordDeliveries({ markdown: "正文提到 out/chart.png 和 [web](https://example.com)", messageId: "m2", environment: "host", workspace: dir, read: readLocal, write });
	assert.equal(writes.length, before, "plain paths and web links create no index");

	// 3. A missing file is skipped, and a message with only missing files records nothing.
	const missingOnly = await recordDeliveries({ markdown: "![gone](file:none.png)", messageId: "m3", environment: "host", workspace: dir, read: readLocal, write });
	assert.equal(missingOnly.length, 0);
	assert.equal(writes.length, before, "nothing is recorded for a delivery that cannot be read");

	// 4. Rewriting the same path yields a different digest, so versions stay distinguishable.
	fs.writeFileSync(path.join(dir, "out/chart.png"), "v2-different");
	await recordDeliveries({ markdown: "![chart](file:out/chart.png)", messageId: "m4", environment: "host", workspace: dir, read: readLocal, write });
	assert.equal(writes.length, before + 1);
	assert.notEqual(writes.at(-1)?.deliveries[0]?.sha256, writes[0]?.deliveries[0]?.sha256, "a new version gets its own digest");

	// 5. Container messages read from /workspace through the injected reader.
	const containerWrites: DeliveryIndexData[] = [];
	const containerRecord = await recordDeliveries({
		markdown: "![shot](file:out/shot.png)",
		messageId: "c1",
		environment: "container",
		workspace: "/workspace",
		read: async absolutePath => {
			assert.equal(absolutePath, "/workspace/out/shot.png");
			return Buffer.from("container-bytes");
		},
		write: data => containerWrites.push(data),
	});
	assert.equal(containerWrites[0]?.environment, "container");
	assert.equal(containerRecord[0]?.mime, "image/png");

	// 6. Only text parts of an assistant message are searched.
	assert.equal(messageText({ content: [{ type: "text", text: "a" }, { type: "toolCall" }, { type: "text", text: "b" }] }), "a\nb");
	assert.equal(messageText({}), "");

	console.log("PASS delivery index: explicit only, identity per version, environment-aware reads");
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);