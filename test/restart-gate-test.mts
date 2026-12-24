// The restart gate: default asks once, only an explicit settings switch skips it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unattendedRestart } from "../server/agent/collaboration.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-restart-gate-"));
const project = path.join(root, "project");
const agent = path.join(root, "agent");
fs.mkdirSync(path.join(project, ".pi"), { recursive: true });
fs.mkdirSync(agent);
const projectSettings = path.join(project, ".pi", "settings.json");
const agentSettings = path.join(agent, "settings.json");
try {
  assert.equal(unattendedRestart(project, agent), false, "missing settings keep the confirmation");
  fs.writeFileSync(projectSettings, JSON.stringify({ mobile: { unattendedRestart: false } }));
  assert.equal(unattendedRestart(project, agent), false, "an explicit false keeps the confirmation");
  fs.writeFileSync(projectSettings, JSON.stringify({ mobile: { unattendedRestart: "yes" } }));
  assert.equal(unattendedRestart(project, agent), false, "a non-boolean value keeps the confirmation");
  fs.writeFileSync(projectSettings, "{ broken");
  assert.equal(unattendedRestart(project, agent), false, "invalid JSON keeps the confirmation");
  fs.writeFileSync(agentSettings, JSON.stringify({ mobile: { unattendedRestart: true } }));
  assert.equal(unattendedRestart(project, agent), true, "the agent settings can opt in");
  fs.writeFileSync(agentSettings, JSON.stringify({ mobile: { unattendedRestart: false } }));
  fs.writeFileSync(projectSettings, JSON.stringify({ mobile: { unattendedRestart: true } }));
  assert.equal(unattendedRestart(project, agent), true, "the project settings can opt in");
  console.log("PASS restart confirmation stays by default and only an explicit boolean opts out");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
