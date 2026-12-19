// Scope snapshots to one workspace, Pi checkout and listener. A preflight has a different HOME and port.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function releaseStore(home, mobile, core, port) {
	const key = createHash("sha256")
		.update(mobile)
		.update("\0")
		.update(core)
		.update("\0")
		.update(port)
		.digest("hex")
		.slice(0, 20);
	return path.join(home, ".pi-mobile", "releases", key);
}

export function releaseIds(store) {
	const manifest = path.join(store, "healthy.json");
	if (!fs.existsSync(manifest)) return [];
	const ids = JSON.parse(fs.readFileSync(manifest, "utf8"));
	if (!Array.isArray(ids) || ids.length > 2 || !ids.every(id => typeof id === "string" && /^build-[a-zA-Z0-9]{6}$/.test(id)))
		throw new Error("Invalid release manifest");
	return ids;
}
