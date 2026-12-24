// Editable configuration only. Execution must copy the validated settings into its own batch.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { initialConfig, labConfig } from "../../frontend/src/domain/labSamples.ts";

export function labSettings(command: {kind:"read"} | {kind:"save"|"check"; body:unknown}) {
  const root = process.env.PI_MOBILE_LAB_DIR ?? join(homedir(), ".pi-mobile", "lab");
  const file = join(root, "editor.json");
  try {
    const current = existsSync(file) ? labConfig.parse(JSON.parse(readFileSync(file,"utf8"))) : initialConfig();
    if (command.kind === "read") return {code:200,body:current};
    const parsed = labConfig.safeParse(command.body);
    if (!parsed.success) return {code:400,body:{error:"请核对题面、检查范围、线路及预算上限"}};
    if (parsed.data.revision !== current.revision) return {code:409,body:{error:"另一端已保存，请保留修改后刷新核对"}};
    if (command.kind === "check") return {code:200,body:parsed.data};
    // No await between revision check and rename: the single Mobile worker serializes saves.
    const next = {...parsed.data,revision:randomUUID()};
    mkdirSync(root,{recursive:true,mode:0o700});
    const tmp = join(root,`${next.revision}.tmp`);
    try {
      writeFileSync(tmp,JSON.stringify(next),{flag:"wx",mode:0o600});
      renameSync(tmp,file);
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp);
    }
    return {code:200,body:next};
  } catch {
    return {code:500,body:{error:"实验配置读写失败，请检查文件格式和存储权限"}};
  }
}
