// Deliveries come only from `file:` links; content is read from the message's own environment.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectDeliveries, deliverySummary, readDelivery } from "../server/delivery/attachments.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-attachments-"));
const readLocal = async (absolutePath: string) => {
	try {
		return fs.readFileSync(absolutePath);
	} catch {
		return undefined;
	}
};

try {
	// --- explicit deliveries only --------------------------------------------------------------
	const markdown = [
		"看这张图 ![chart](file:out/chart.png)",
		"报告见 [report](file:report.md)，同一张图再贴一次 ![again](file:out/chart.png)",
		"普通链接 [docs](https://example.com/x) 不算交付。",
		"普通路径 out/chart.png 写在正文里也不算。",
		"```",
		"![code](file:should-not-count.png)",
		"```",
	].join("\n");
	const deliveries = collectDeliveries(markdown);
	assert.deepEqual(
		deliveries.map(item => `${item.kind}:${item.path}`),
		["image:out/chart.png", "file:report.md"],
		"only file: links count, repeats collapse, code blocks are ignored",
	);
	assert.equal(deliveries[0]?.label, "chart", "the alt text becomes the label");
	assert.equal(deliveries[1]?.label, "report");

	assert.deepEqual(collectDeliveries("no links here"), [], "plain text delivers nothing");
	assert.deepEqual(collectDeliveries("[web](https://example.com/a.png)"), [], "http links are not deliveries");
	assert.deepEqual(collectDeliveries("![img](file:shot.PNG)")[0]?.kind, "image", "the extension marks an image even without !");

	// --- content identity from the originating environment --------------------------------------
	fs.mkdirSync(path.join(dir, "out"), { recursive: true });
	fs.writeFileSync(path.join(dir, "out/chart.png"), "png-bytes");
	fs.writeFileSync(path.join(dir, "report.md"), "# report\n");
	const chart = await readDelivery(deliveries[0]!, dir, readLocal);
	assert.ok(chart, "an existing delivery is read");
	assert.equal(chart.size, 9);
	assert.equal(chart.mime, "image/png");
	assert.equal(chart.sha256.length, 64);
	assert.equal(chart.absolute, path.join(dir, "out/chart.png"));

	// The same path with different content must produce a different identity.
	fs.writeFileSync(path.join(dir, "out/chart.png"), "png-bytes-v2");
	const again = await readDelivery(deliveries[0]!, dir, readLocal);
	assert.ok(again);
	assert.notEqual(again.sha256, chart.sha256, "rewritten content gets a new digest");

	// A missing file is reported as absent instead of being invented.
	const missing = await readDelivery({ path: "nope.txt", label: "nope", kind: "file" }, dir, readLocal);
	assert.equal(missing, undefined, "missing deliveries are not recorded");

	// Container reads use the same shape; here a stub stands in for the docker path.
	const containerRecord = await readDelivery({ path: "out/chart.png", label: "chart", kind: "image" }, "/workspace", async absolutePath => {
		assert.equal(absolutePath, "/workspace/out/chart.png", "container paths resolve against its workspace");
		return Buffer.from("from-container");
	});
	assert.ok(containerRecord);
	assert.equal(containerRecord.absolute, "/workspace/out/chart.png");

	const summary = deliverySummary(again);
	assert.deepEqual(Object.keys(summary).sort(), ["kind", "mime", "path", "sha256", "size"], "the index keeps identity, not content");
	console.log("PASS attachments: explicit file: links only, content identity per environment");
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);