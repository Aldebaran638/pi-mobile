// A container delivery stays openable after the container is gone: copies live on the host.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectDeliveries, readDelivery } from "../server/delivery/attachments.mts";
import { DeliveryStore } from "../server/delivery/delivery-store.mts";
import { create, remove, start } from "../server/containers/containers.mts";

const suffix = Math.random().toString(36).slice(2, 8);
const name = `test-deliv-${suffix}`;
const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deliv-container-"));
const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deliv-store-"));
let created = false;

const inside = (script: string) => spawnSync("docker", ["exec", "-w", "/workspace", "--user", "node", name, "sh", "-c", script], { encoding: "utf8", timeout: 20_000 });
const readFromContainer = async (absolutePath: string) => {
	const result = spawnSync("docker", ["exec", "--user", "node", name, "cat", "--", absolutePath], { timeout: 20_000 });
	return result.status === 0 ? (result.stdout as Buffer) : undefined;
};

try {
	const image = spawnSync("docker", ["images", "--format", "{{.Repository}}:{{.Tag}}"], { encoding: "utf8" }).stdout.split("\n").find(line => line.startsWith("pi-mobile-dev"));
	assert.ok(image, "the dev image exists");
	create({ name, workspace: { kind: "bind", path: hostDir }, image });
	created = true;
	start(name);
	// The entrypoint seeds once; give it a moment before writing.
	for (let i = 0; i < 40; i++) {
		const probe = inside("echo ready");
		if (probe.status === 0) break;
		await new Promise(resolve => setTimeout(resolve, 200));
	}

	const store = new DeliveryStore(storeDir);
	const record = async (payload: string) => {
		inside(`mkdir -p /workspace/out && printf '%s' ${JSON.stringify(payload)} > /workspace/out/shot.png`);
		const refs = collectDeliveries("![shot](file:out/shot.png)");
		assert.equal(refs.length, 1);
		const delivery = await readDelivery(refs[0]!, "/workspace", readFromContainer);
		assert.ok(delivery, "the container delivery is readable");
		return store.save(Buffer.from(await readFromContainer(delivery.absolute) ?? []), {
			messageId: `m-${payload}`,
			sessionFile: "container:test",
			environment: "container",
			path: delivery.path,
			kind: delivery.kind,
			mime: delivery.mime,
		});
	};

	const v1 = await record("v1-inside-container");
	const v2 = await record("v2-inside-container-longer");
	assert.notEqual(v1.sha256, v2.sha256, "two versions keep their own digest");

	// Removing the container must not touch the copies.
	remove(name);
	created = false;
	assert.equal(store.blob(v1.sha256)?.toString(), "v1-inside-container", "the older copy survives the container");
	assert.equal(store.blob(v2.sha256)?.toString(), "v2-inside-container-longer", "the newer copy survives the container");
	assert.deepEqual(fs.readdirSync(storeDir, { recursive: true }).map(String).filter(entry => entry.endsWith(".tmp")), [], "no partial copy is left");

	// A delivery that was never readable is never indexed.
	const missing = await readDelivery({ path: "out/missing.png", label: "missing", kind: "image" }, "/workspace", readFromContainer);
	assert.equal(missing, undefined, "an unreadable container file is not recorded");

	console.log("PASS container delivery: two versions copied out, both readable after the container is removed");
} finally {
	if (created) {
		try {
			remove(name, { volumes: true });
		} catch {}
	}
	fs.rmSync(hostDir, { recursive: true, force: true });
	fs.rmSync(storeDir, { recursive: true, force: true });
}
process.exit(0);