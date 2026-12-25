// Isolated migration and private-idea round trip. No model connection.
import assert from "node:assert/strict";
// These cases exercise the legacy prompt path and its old read/write timing.
process.env.PI_MOBILE_TASK_CONTEXT = "legacy";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createAgentSession,SessionManager} from "../server/agent/pi.mts";
import {Checklist} from "../server/tasks/checklist.mts";
import {privateIdeas} from "../server/ideas/private-ideas.mts";

const root=fs.mkdtempSync(path.join(os.tmpdir(),"pm-tree-"));
process.env.PI_MOBILE_WORKSPACE=path.resolve(import.meta.dirname,"..");
process.env.PI_OFFLINE="1";
process.env.PI_CODING_AGENT_DIR=root;
async function open(manager:SessionManager){
 const {session}=await createAgentSession({sessionManager:manager,cwd:root,agentDir:root});
 const board=new Checklist();
 const tool=board.attach(session);
 return {session,board,tool};
}
try{
 const manager=SessionManager.create(root,root);
 const fork=manager.appendMessage({role:"user",content:"start",timestamp:1});
 const source=fs.readFileSync(path.resolve(import.meta.dirname,"../docs/requirements.md"),"utf8");
 let group="";
 const legacy=source.split("\n").flatMap(line=>{
  if(line.startsWith("## "))group=line.slice(3);
  const match=/^- \[.\] ([A-Z]\d+) (.*)$/.exec(line);
  return match?[{id:match[1],text:match[2],group,status:match[1]==="N04"?"blocked":"done",result:`evidence ${match[1]}`}]:[];
 });
 assert.equal(legacy.length,47);
 manager.appendCustomEntry("mobile-requirements",legacy);
 manager.appendCustomEntry("mobile-checklist",{treeVersion:2,items:[
  {id:"P01",text:"S04 · 01 恢复",status:"done",result:"passed"},
  {id:"N04",text:"unrelated",status:"pending"},
  {id:"U282924",text:"新版施工：核实基线",status:"pending"},
  {id:"U496454",text:"A",status:"done"},
  {id:"U198796",text:"A1",status:"done"},
  {id:"U111111",text:"child",parent:"N04",depends:["P01"],status:"active"},
 ]});
 const file=manager.getSessionFile()!;
 const {board,session,tool}=await open(manager);
 const original=fs.readFileSync(file);
 const before=board.phoneSnapshot();
 assert.deepEqual(before.project.slice(0,47),legacy);
 assert.equal(before.project.length,53);
 assert.equal(before.project[47].parent,"S04");
 assert.equal(before.project[48].group,"未归类");
 assert.notEqual(before.project[48].id,"N04");
 assert.equal(before.project[50].parent,"U282924");
 assert.equal(before.project[51].parent,"U496454");
 assert.equal(before.project[52].parent,before.project[48].id);
 assert.deepEqual(before.project[52].depends,["P01"]);
 assert.deepEqual(before.steps,[]);
 assert(before.history.every(event=>event.list==="project"));
 assert(before.review.some(r=>r.id==="R09"));
 assert(before.review.some(r=>r.id==="L03"));
 assert.equal(before.run,undefined);
 const state=privateIdeas(root,manager);
 const privateText="PERSONAL-IDEA-ONLY";
 const draft={...state,items:[{id:"a".repeat(32),text:privateText,done:true},{id:"b".repeat(32),text:"旧数据没有完成状态"}]};
 const saved=privateIdeas(root,manager,draft);
 assert.equal(saved.items[0].done,true);
 assert.equal(saved.items[1].done,undefined);
 assert.throws(()=>privateIdeas(root,manager,draft),/未覆盖/);
 const toggled=privateIdeas(root,manager,{...saved,items:saved.items.map(row=>({...row,done:false}))});
 assert.deepEqual(toggled.items[0],{id:"a".repeat(32),text:privateText,done:false});
 assert(!board.prompt().includes(privateText));
 assert(!JSON.stringify(await tool.execute({read:true})).includes(privateText));
 assert.deepEqual(fs.readFileSync(file),original);
 await tool.execute({ids:["U111111"],status:"done",result:"migrated"});
 await tool.execute({list:"project",change:{kind:"add",text:"tree"}});
 const id=board.snapshot().project.at(-1)!.id;
 await tool.execute({list:"project",change:{kind:"split",id,parts:["one","two"]}});
 const after=board.phoneSnapshot();
 assert.equal(after.history.at(-1)?.list,"project");
 assert.deepEqual(after.project.slice(0,47),legacy);
 assert.equal(fs.readdirSync(path.join(root,".mobile-task-backups")).length,1);
 session.dispose();
 const next=await open(SessionManager.open(file));
 assert.deepEqual(next.board.phoneSnapshot(),after);
 assert.deepEqual(privateIdeas(root,next.session.sessionManager).items,toggled.items);
 next.session.dispose();
 const old=SessionManager.open(file);
 old.appendCustomEntry("mobile-requirements",legacy);
 const rollback=await open(old);
 await assert.rejects(rollback.tool.execute({list:"project",change:{kind:"add",text:"silent overwrite"}}),/旧版/);
 rollback.session.dispose();
 const branch=SessionManager.open(file);
 branch.branch(fork);
 branch.appendMessage({role:"user",content:"branch",timestamp:2});
 assert.deepEqual(privateIdeas(root,branch).items,[]);
 assert.throws(()=>privateIdeas(root,branch,draft),/分支/);
 console.log("PASS 47 legacy IDs, backup, review:",before.review.map(r=>r.id),"reload, rollback lock, private branch isolation");
}finally{fs.rmSync(root,{recursive:true,force:true});}
