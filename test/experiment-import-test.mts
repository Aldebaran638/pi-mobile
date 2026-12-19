// Verify the read-only import preview: the cut is the reference message (up to and including it is the
// recorded scene, after is subsequent and excluded); permission authorizations and credentials are
// filtered out of the record and listed as excluded; delivered files without a captured version are
// missing; a running task is excluded, not imported; private inspirations are always excluded; an
// unknown reference imports nothing.
import assert from "node:assert/strict";
import { buildImportPreview, type ImportMessage } from "../server/experiment-import.mts";

const messages: ImportMessage[] = [
	{ id: "m1", role: "user" },
	{ id: "m2", role: "assistant", deliveredFiles: ["out/report.png", "out/missing.png"] },
	{ id: "m3", role: "assistant", kind: "permission" },
	{ id: "m4", role: "assistant" },
	{ id: "m5", role: "user", kind: "credential" },
	{ id: "m6", role: "assistant" }, // after the cut
];
const fileVersions = [{ path: "out/report.png", sha256: "aa" }];
const taskBoard = { revision: "r1", tasks: [
	{ id: "t1", status: "done" },
	{ id: "t2", status: "active" },
	{ id: "t3", status: "pending" },
] };

// Cut at m4: m1..m4 are recorded (m3 is a permission, filtered), m5/m6 are subsequent.
{
	const p = buildImportPreview({
		messages, referenceId: "m4", taskBoard, fileVersions,
		supplements: [{ kind: "note", label: "extra context" }],
		privateInspirations: ["unsent idea"],
	});
	assert.deepEqual(p.recorded.messages.map((m) => m.id), ["m1", "m2", "m4"], "up to and including the cut, minus the permission grant");
	assert.deepEqual(p.excluded.subsequent.map((m) => m.id), ["m5", "m6"], "everything after the cut is subsequent");
	assert.deepEqual(p.excluded.authorizations.map((m) => m.id), ["m3"], "the permission grant is excluded, not imported");
	assert.deepEqual(p.excluded.credentials, [], "the credential is after the cut, so it is subsequent, not a recorded credential");
	assert.deepEqual(p.missing.unrecordedFiles, ["out/missing.png"], "a delivered file without a captured version is missing");
	assert.deepEqual(p.excluded.privateInspirations, ["unsent idea"], "private inspirations are always excluded");
	assert.deepEqual(p.excluded.inProgressTasks.map((t) => t.id), ["t2"], "a running task is excluded, not imported");
	assert.deepEqual(p.supplements, [{ kind: "note", label: "extra context" }], "the user's supplements are recorded");
	assert.equal(p.recorded.taskBoard?.revision, "r1", "the recorded task board is imported");
	assert.equal(p.missing.noTaskBoard, false);
}

// A credential within the cut is filtered from the record and listed as excluded.
{
	const p = buildImportPreview({
		messages: [{ id: "a", role: "user" }, { id: "b", role: "user", kind: "credential" }, { id: "c", role: "assistant" }],
		referenceId: "c", fileVersions: [], supplements: [], privateInspirations: [],
	});
	assert.deepEqual(p.recorded.messages.map((m) => m.id), ["a", "c"], "the credential is not in the recorded scene");
	assert.deepEqual(p.excluded.credentials.map((m) => m.id), ["b"], "the credential is listed as excluded");
	assert.equal(p.missing.noTaskBoard, true, "no task board at the cut is reported missing");
}

// An unknown reference imports nothing: the whole record is subsequent.
{
	const p = buildImportPreview({
		messages, referenceId: "nope", taskBoard, fileVersions, supplements: [], privateInspirations: [],
	});
	assert.deepEqual(p.recorded.messages, [], "an unknown cut records nothing");
	assert.equal(p.excluded.subsequent.length, messages.length, "the whole record is subsequent");
}

// No supplements and no inspirations leave those sections empty.
{
	const p = buildImportPreview({
		messages: [{ id: "x", role: "user" }], referenceId: "x", fileVersions: [], supplements: [], privateInspirations: [],
	});
	assert.deepEqual(p.supplements, []);
	assert.deepEqual(p.excluded.privateInspirations, []);
	assert.deepEqual(p.missing.unrecordedFiles, []);
}

console.log("PASS experiment import: cut separates recorded from subsequent, permission/credential filtered, missing files reported, in-progress task excluded, inspirations excluded, unknown cut imports nothing");
