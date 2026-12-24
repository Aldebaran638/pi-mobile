import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {labSettings} from "../server/lab/lab-config.mts";
import {initialConfig} from "../frontend/src/domain/labSamples.ts";

const root=mkdtempSync(join(tmpdir(),"lab-editor-"));
process.env.PI_MOBILE_LAB_DIR=root;
try {
  const config=initialConfig();
  const save=(body:unknown)=>labSettings({kind:"save",body});
  for(const patch of [{provider:"paid"},{repeat:0},{minutes:61},{tokens:1.5},{requests:101},{questions:[]},{model:"override"}]){
    assert.equal(save({...config,...patch}).code,400);
  }
  config.questions[0]!.prompt=" ";
  assert.equal(save(config).code,400);
  config.questions[0]!.prompt="新题";
  assert.equal(save(config).code,400);
  config.questions[0]!.generic=true;
  config.questions[1]!.selected=true;
  config.repeat=3;
  assert.equal(labSettings({kind:"check",body:config}).code,200);
  assert.deepEqual(labSettings({kind:"read"}).body,initialConfig());
  const saved=save(config);
  assert.equal(saved.code,200);
  assert.equal(save(config).code,409);
  assert.deepEqual(labSettings({kind:"read"}),saved);
  console.log("PASS isolated lab editor: validation, read-only checks, restore and stale revision");
} finally {rmSync(root,{recursive:true,force:true});}
