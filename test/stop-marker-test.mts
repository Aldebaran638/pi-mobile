// Queue auto-resume must stop at anything the user stopped after the last queued message.
import assert from "node:assert/strict";
import { stopBlocksResume } from "../server/sessions/queue-resume.mts";

assert.equal(stopBlocksResume(undefined, 0), false, "no recorded stop means no block");
assert.equal(stopBlocksResume("soon", 0), false, "a damaged marker must not block forever");
assert.equal(stopBlocksResume(10, 20), false, "a stop older than the queue change is history");
assert.equal(stopBlocksResume(20, 20), true, "a stop at the same moment still counts as a stop");
assert.equal(stopBlocksResume(30, 20), true, "a stop after the queue changed blocks auto-resume");
console.log("PASS a stop recorded after the queue change blocks automatic resumption");
