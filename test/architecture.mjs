import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.dirname(import.meta.dirname);
const files = ["run.sh", "run-test.sh"];
for (const folder of ["server", "tools", "test"]) {
  for (const name of fs.readdirSync(path.join(root, folder), {recursive: true})) {
    if (/\.(mjs|mts|sh)$/.test(name)) files.push(path.join(folder, name));
  }
}
for (const file of files) {
  if (file === "test/architecture.mjs") continue;
  const source = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(source, /source-resolver\.ts|\.\.\/packages\/|@earendil-works\/pi-[\w-]+\//, file);
  if (file !== "server/agent/pi.mts" && file !== "tools/prepare-service.mjs") assert.doesNotMatch(source, /@local\/pi-runtime/, file);
  if (!file.startsWith("server/")) continue;
  assert.doesNotMatch(source, /@earendil-works\//, file);
  for (const [,ref] of source.matchAll(/(?:from\s+|import\(|new URL\()["'](\.[^"']+)["']/g)) {
    const target = path.resolve(root, path.dirname(file), ref);
    assert.ok(target.startsWith(root + path.sep) && fs.existsSync(target), file + " -> " + ref);
  }
}
assert.ok(fileURLToPath(import.meta.resolve("@local/pi-runtime")).startsWith(root + "/node_modules/"));
console.log("PASS platform imports and installed SDK boundary");
