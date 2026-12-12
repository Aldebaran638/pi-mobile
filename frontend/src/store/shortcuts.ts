// 快捷键绑定的前端状态：服务端把 shortcuts.json 里的值广播下来，改动经 WS 回写。
import {create} from "zustand";
import {defaultBindings,normalizeBindings,type Bindings,type ShortcutId} from "../domain/shortcuts";
import {send} from "./runtime";

// Composer 的键盘监听在事件回调里读它，不走 React 渲染，所以既要 store 也要同步缓存。
let cache: Bindings = {...defaultBindings};
export const useShortcutsStore = create<{bindings: Bindings}>()(()=>({bindings: cache}));

export function bindings(): Bindings {
  return cache;
}

function apply(next: Bindings) {
  cache = next;
  useShortcutsStore.setState({bindings: next});
}

// 收到服务端广播（含 requestId 回包、别的设备改过之后的推送）。
export function applyRemoteBindings(raw: unknown) {
  apply(normalizeBindings(raw));
}

export function requestBindings() {
  send({type:"shortcuts-get"});
}

// 先本地生效再回写：服务端广播回来会覆盖成文件里的真值，写完即可见。
export function saveBindings(next: Bindings) {
  apply(normalizeBindings(next));
  send({type:"shortcuts-set",bindings:cache});
}

export function setBinding(id: ShortcutId, value: string) {
  saveBindings({...cache, [id]: value});
}

export function resetBinding(id: ShortcutId) {
  saveBindings({...cache, [id]: defaultBindings[id]});
}

export function resetAllBindings() {
  saveBindings({...defaultBindings});
}