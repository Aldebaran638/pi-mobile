// Host-side container management: three workspace kinds, independent volumes, deletion that keeps host data.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	assertName,
	create,
	exec,
	inspect,
	list,
	remove,
	resolveWorkspace,
	start,
	stop,
} from "../server/containers/containers.mts";

const suffix = Math.random().toString(36).slice(2, 8);
const names = {
	volumeA: `test-vol-a-${suffix}`,
	volumeB: `test-vol-b-${suffix}`,
	readWrite: `test-rw-${suffix}`,
	readOnly: `test-ro-${suffix}`,
};
const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-containers-"));
const created: string[] = [];

function cleanup() {
	for (const name of created) {
		try {
			remove(name, { volumes: true });
		} catch {
			// Best effort: a failed cleanup must not hide the original failure.
		}
	}
	fs.rmSync(hostDir, { recursive: true, force: true });
}

function capture(name: string, argv: string[]): { status: number | null; out: string } {
	const result = spawnSync("docker", ["exec", "-w", "/workspace", name, ...argv], { encoding: "utf8" });
	return { status: result.status, out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

try {
	// --- name and workspace rules -------------------------------------------------------------
	assert.equal(assertName(names.volumeA), names.volumeA);
	for (const bad of ["AB", "a", "with_underscore", "-lead", "x".repeat(45)]) {
		assert.throws(() => assertName(bad), /容器名/, bad);
	}
	assert.deepEqual(resolveWorkspace({ kind: "volume" }), { type: "volume", source: "", readOnly: false });
	assert.throws(() => resolveWorkspace({ kind: "bind", path: "relative/dir" }), /绝对路径/);
	assert.throws(() => resolveWorkspace({ kind: "bind", path: path.join(hostDir, "missing") }), /不存在/);
	for (const forbidden of ["/", "/etc", "/var/run", os.homedir()]) {
		assert.throws(() => resolveWorkspace({ kind: "bind", path: forbidden }), /不能/, forbidden);
	}
	assert.deepEqual(resolveWorkspace({ kind: "bind", path: hostDir, readOnly: true }), {
		type: "bind",
		source: fs.realpathSync(hostDir),
		readOnly: true,
	});

	// --- empty volume: independent, survives stop/start ---------------------------------------
	const volumeA = create({ name: names.volumeA, workspace: { kind: "volume" } });
	created.push(names.volumeA);
	assert.equal(volumeA.workspace.type, "volume", "workspace is a named volume");
	assert.equal(volumeA.homeVolume, `${names.volumeA}-home`, "each container gets its own home volume");
	start(names.volumeA);
	exec(names.volumeA, ["sh", "-c", "echo alpha > /workspace/marker.txt"]);
	assert.equal(capture(names.volumeA, ["cat", "/workspace/marker.txt"]).out, "alpha", "volume is writable");

	const volumeB = create({ name: names.volumeB, workspace: { kind: "volume" } });
	created.push(names.volumeB);
	start(names.volumeB);
	assert.notEqual(capture(names.volumeB, ["cat", "/workspace/marker.txt"]).status, 0, "a second volume starts empty");
	exec(names.volumeB, ["sh", "-c", "echo beta > /workspace/marker.txt"]);

	stop(names.volumeA);
	assert.equal(inspect(names.volumeA)?.running, false, "stop works");
	start(names.volumeA);
	assert.equal(capture(names.volumeA, ["cat", "/workspace/marker.txt"]).out, "alpha", "volume data survives restart");

	// --- bound host directory: reads/writes only there, read-only refuses writes ---------------
	fs.writeFileSync(path.join(hostDir, "host.txt"), "from-host\n");
	const readWrite = create({ name: names.readWrite, workspace: { kind: "bind", path: hostDir } });
	created.push(names.readWrite);
	start(names.readWrite);
	assert.equal(readWrite.workspace.type, "bind");
	assert.equal(readWrite.workspace.readOnly, false);
	assert.equal(capture(names.readWrite, ["cat", "/workspace/host.txt"]).out, "from-host", "host files are visible");
	exec(names.readWrite, ["sh", "-c", "echo written > /workspace/from-container.txt"]);
	assert.equal(fs.readFileSync(path.join(hostDir, "from-container.txt"), "utf8").trim(), "written", "writes land in the chosen directory");

	const readOnly = create({ name: names.readOnly, workspace: { kind: "bind", path: hostDir, readOnly: true } });
	created.push(names.readOnly);
	start(names.readOnly);
	assert.equal(readOnly.workspace.readOnly, true);
	assert.equal(capture(names.readOnly, ["cat", "/workspace/host.txt"]).out, "from-host", "read-only still reads");
	assert.notEqual(capture(names.readOnly, ["sh", "-c", "echo nope > /workspace/denied.txt"]).status, 0, "read-only refuses writes");

	// The home volume is per container, so two containers never share Pi state.
	exec(names.readWrite, ["sh", "-c", "echo mine > /home/node/.pi/marker"]);
	assert.notEqual(capture(names.readOnly, ["cat", "/home/node/.pi/marker"]).status, 0, "home volumes are separate");

	// --- listing and deletion ----------------------------------------------------------------
	const managed = list().map(info => info.name);
	for (const name of Object.values(names)) assert.ok(managed.includes(name), `${name} is listed`);

	remove(names.readWrite);
	created.splice(created.indexOf(names.readWrite), 1);
	assert.equal(inspect(names.readWrite), undefined, "container is gone");
	assert.equal(fs.readFileSync(path.join(hostDir, "from-container.txt"), "utf8").trim(), "written", "bound host files are never deleted");
	assert.ok(!list().some(info => info.name === names.readWrite), "removed container leaves the list");

	// Removing with volumes reclaims only the container's own volumes.
	remove(names.volumeB, { volumes: true });
	created.splice(created.indexOf(names.volumeB), 1);
	const leftover = spawnSync("docker", ["volume", "ls", "--format", "{{.Name}}"], { encoding: "utf8" }).stdout ?? "";
	assert.ok(!leftover.includes(`${names.volumeB}-home`), "home volume removed on request");
	assert.ok(!leftover.includes(`${names.volumeB}-workspace`), "workspace volume removed on request");

	console.log("PASS containers: volume, bind, read-only, isolated home volumes, delete keeps host data");
} finally {
	cleanup();
}
process.exit(0);