// 目录别名的前端状态：服务端把 directories.json 里的值广播下来，改动经 WS 回写。
import {create} from "zustand";
import {send} from "./runtime";

export type Aliases = Record<string, string>;

let cache: Aliases = {};
export const useAliasesStore = create<{aliases: Aliases}>()(()=>({aliases: cache}));

export function aliases(): Aliases {
  return cache;
}

// 空串表示删除别名。
export function setAlias(cwd: string, alias: string) {
  const name = alias.trim();
  const next = {...cache};
  if (name) next[cwd] = name; else delete next[cwd];
  cache = next;
  useAliasesStore.setState({aliases: next});
  send({type:"aliases-set",cwd,alias:name});
}

export function requestAliases() {
  send({type:"aliases-get"});
}

// 只收绝对路径与字符串值：文件可手改，属于信任边界。
export function applyRemoteAliases(raw: unknown) {
  const source = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const next: Aliases = {};
  for (const [cwd, alias] of Object.entries(source)) {
    if (!cwd.startsWith("/") || typeof alias !== "string") continue;
    const name = alias.trim();
    if (name) next[cwd] = name;
  }
  cache = next;
  useAliasesStore.setState({aliases: next});
}
