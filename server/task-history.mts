// Read legacy task snapshots without changing the session leaf during startup or handoff.
import fs from "node:fs";
import path from "node:path";
import {createHash, randomUUID} from "node:crypto";
import type {AgentSession} from "@earendil-works/pi-coding-agent";
import type {Requirements} from "./task-edit.mts";

export type Review = {id:string; reason:string; original?:string; status?:string};
export type History = {id:string; list:string; at:string; summary:string};
const labels={done:"已完成",active:"进行中",blocked:"阻塞",pending:"待办"};

export function recordChanges(history:History[],list:string,at:string,previous:Requirements,rows:Requirements){
 const old=new Map(previous.map((row,index)=>[row.id,{row,index}]));
 rows.forEach((row,index)=>{
  const before=old.get(row.id);
  old.delete(row.id);
  const parts:string[]=[];
  if(!before)parts.push(`新增 · ${row.text}`);
  else {
   const prior=before.row;
   if(row.text!==prior.text)parts.push(`改名 · ${prior.text} → ${row.text}`);
   if(row.parent!==prior.parent)parts.push(`上级 ${row.parent??"无"}`);
   if(row.depends?.length!==prior.depends?.length||row.depends?.some((id,i)=>id!==prior.depends?.[i]))parts.push(`依赖 ${row.depends?.join("、")||"无"}`);
   if(previous.length===rows.length&&before.index!==index)parts.push("调整顺序");
  }
  if(before?.row.status!==row.status)parts.push(labels[row.status]);
  if(row.result&&row.result!==before?.row.result)parts.push(row.result);
  if(row.next&&row.next!==before?.row.next)parts.push(`下一步：${row.next}`);
  if(parts.length)history.push({id:row.id,list,at,summary:parts.join(" · ")});
 });
 for(const [id,{row}] of old)history.push({id,list,at,summary:`已删除 · ${row.text}`});
}

export function reconcile(rows:Requirements,removed:string[],archive:Requirements):Review[]{
 const gaps=new Map([["R09","压缩中崩溃未验收"],["C04","批量草稿跨刷新未验收"],["C07","未批准的模型选择未验收"],["L01","旧服务内存状态缺少核对依据"],["L03","仅演练了隔离回滚"],["R04","结果未知时未主动询问"]]);
 const current=new Map(rows.map(row=>[row.id,row]));
 return archive.flatMap(({id,text,status,group})=>{
  const item=current.get(id);
  const reasons:string[]=[];
  if(!item)reasons.push(removed.includes(id)?"会话已删除，未重新创建":"仅见于旧文档，未自动导入");
  else {
   if(item.status!==status||item.text!==text||item.group!==group)reasons.push("与旧文档不一致，保留会话版本");
   if(gaps.has(id))reasons.push(gaps.get(id)!);
  }
  return reasons.length?[{id,reason:reasons.join("；"),original:text,status:labels[status]}]:[];
 });
}

// A separate, immutable backup of task entries only. No chat, attachments or private ideas.
export function backupTasks(session:AgentSession,revision:string,archive:string){
 const file=session.sessionFile!;
 const dir=path.join(path.dirname(file),".mobile-task-backups");
 const name=createHash("sha256").update(file).update(revision).digest("hex");
 const target=path.join(dir,`${name}.json`);
 if(fs.existsSync(target))return;
 const entries=session.sessionManager.getBranch().filter(entry=>entry.type==="custom"&&["mobile-checklist","mobile-requirements","mobile-task-mode","mobile-task-run"].includes(entry.customType));
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const tmp=`${target}.${randomUUID()}.tmp`;
 try{
  fs.writeFileSync(tmp,JSON.stringify({revision,entries,archive}),{flag:"wx",mode:0o600,flush:true});
  fs.renameSync(tmp,target);
 }finally{fs.rmSync(tmp,{force:true});}
}
