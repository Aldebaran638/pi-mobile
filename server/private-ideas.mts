// Private notes live outside the session log. Branches inherit only snapshots on their ancestry.
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { SessionManager } from "@earendil-works/pi-coding-agent";

const Notes = Type.Array(Type.Object({id:Type.String({pattern:"^[a-f0-9]{32}$"}),text:Type.String({minLength:1,maxLength:4096,pattern:"\\S"}),done:Type.Optional(Type.Boolean())},{additionalProperties:false}),{maxItems:256});
const Revision = Type.Object({ revision:Type.String(), items:Notes });
type Snapshot = Static<typeof Revision>;

export function privateIdeas(directory:string, manager:SessionManager, change?:unknown){
 const branch=manager.getBranch();
 const anchor=branch.at(-1)?.id;
 const file=manager.getSessionFile();
 if(!anchor||!file||!fs.existsSync(file))throw new Error("会话尚未保存，灵感暂存在本机");
 const name=createHash("sha256").update(file).update(manager.getSessionId()).digest("hex");
 const target=path.join(directory,"ideas",`${name}.json`);
 const snapshots=new Map<string,Snapshot>();
 if(fs.existsSync(target)){
  const saved:unknown=JSON.parse(fs.readFileSync(target,"utf8"));
  if(!Value.Check(Type.Array(Type.Tuple([Type.String(),Revision])),saved))throw new Error("灵感记录损坏，未覆盖");
  for(const [id,row] of saved)snapshots.set(id,row);
 }
 const previous=branch.findLast(entry=>snapshots.has(entry.id));
 const current=previous?snapshots.get(previous.id)!:{revision:"empty",items:[]};
 if(change===undefined)return {...current,anchor};
 if(!Value.Check(Type.Object({revision:Type.String(),anchor:Type.String(),items:Notes}),change))throw new Error("灵感格式或数量超限");
 if(!branch.some(entry=>entry.id===change.anchor)||change.revision!==current.revision)throw new Error("分支或灵感已变化，未覆盖，请核对本机暂存");
 if(new Set(change.items.map(item=>item.id)).size!==change.items.length)throw new Error("灵感编号重复");
 const updated={revision:randomUUID(),items:change.items};
 snapshots.set(anchor,updated);
 fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
 const tmp=`${target}.${updated.revision}.tmp`;
 try{
  fs.writeFileSync(tmp,JSON.stringify([...snapshots]),{flag:"wx",mode:0o600,flush:true});
  fs.renameSync(tmp,target);
 }finally{fs.rmSync(tmp,{force:true});}
 return {...updated,anchor};
}
