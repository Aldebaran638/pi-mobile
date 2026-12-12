// 可配置快捷键：解析 "Ctrl+Shift+Enter" 这类绑定串，和键盘事件比对，读写 localStorage。
export type ShortcutId = "abort" | "cyclePermission" | "togglePlan" | "refresh" | "queueSend" | "steerSend";
export type Binding = {key: string; ctrl: boolean; alt: boolean; shift: boolean};
export type Bindings = Record<ShortcutId, string>;
// 原生事件与 React 的合成事件都能满足这个形状，调用方不用转换类型。
export type KeyLike = {key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean};

export const shortcutMeta: {id: ShortcutId; name: string; hint: string}[] = [
  {id: "abort", name: "暂停当前回合", hint: "生成、压缩或 bash 指令进行中时中止"},
  {id: "cyclePermission", name: "轮换权限模式", hint: "严格 → 询问 → 放行"},
  {id: "togglePlan", name: "计划模式开关", hint: "只读探索，不改文件"},
  {id: "refresh", name: "刷新会话状态", hint: "从会话文件重新读取"},
  {id: "queueSend", name: "排队发送", hint: "生成中按下时排进队列；空闲时就是普通发送"},
  {id: "steerSend", name: "插入当前回合", hint: "生成中按下时作为转向消息插进当前回合"},
];

export const defaultBindings: Bindings = {
  abort: "Escape",
  cyclePermission: "Shift+Tab",
  togglePlan: "Alt+P",
  refresh: "Alt+R",
  queueSend: "Ctrl+Enter",
  steerSend: "Ctrl+Shift+Enter",
};

const storageKey = "pi-shortcuts";
const modifierNames = new Set(["ctrl", "control", "meta", "cmd", "command", "alt", "shift"]);

// macOS 上用户按的是 ⌘，绑定时统一写成 Ctrl；比对时两者等价。
export function parseBinding(text: string): Binding | null {
  const parts = text.split("+").map(part => part.trim().toLowerCase()).filter(Boolean);
  const key = parts.pop();
  if (!key || modifierNames.has(key)) return null;
  const mods = new Set<string>();
  for (const part of parts) {
    if (!modifierNames.has(part)) return null;
    mods.add(part);
  }
  return {key, ctrl: mods.has("ctrl") || mods.has("control") || mods.has("meta") || mods.has("cmd") || mods.has("command"), alt: mods.has("alt"), shift: mods.has("shift")};
}

export function formatBinding(binding: Binding): string {
  const parts: string[] = [];
  if (binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");
  parts.push(binding.key.length === 1 ? binding.key.toUpperCase() : binding.key.replace(/^\w/, first => first.toUpperCase()));
  return parts.join("+");
}

// 从键盘事件取出规范化绑定串；只按修饰键本身时返回 null（录制中要忽略）。
export function bindingFromEvent(event: KeyLike): string | null {
  const key = event.key.toLowerCase();
  if (["control", "alt", "shift", "meta", "os"].includes(key)) return null;
  return formatBinding({key, ctrl: event.ctrlKey || event.metaKey, alt: event.altKey, shift: event.shiftKey});
}

export function matches(event: KeyLike, text: string): boolean {
  const binding = parseBinding(text);
  if (!binding) return false;
  return event.key.toLowerCase() === binding.key
    && (event.ctrlKey || event.metaKey) === binding.ctrl
    && event.altKey === binding.alt
    && event.shiftKey === binding.shift;
}

// 同时匹配多个时取更具体的（修饰键更多的），这样 Ctrl+Enter 不会被 Ctrl+Shift+Enter 抢走。
export function matchShortcut(event: KeyLike, bindings: Bindings, ids: ShortcutId[]): ShortcutId | undefined {
  let best: ShortcutId | undefined;
  let bestWeight = -1;
  for (const id of ids) {
    if (!matches(event, bindings[id])) continue;
    const weight = (bindings[id].includes("Ctrl") ? 4 : 0) + (bindings[id].includes("Alt") ? 2 : 0) + (bindings[id].includes("Shift") ? 1 : 0);
    if (weight > bestWeight) { best = id; bestWeight = weight; }
  }
  return best;
}

export function loadBindings(): Bindings {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (!raw || typeof raw !== "object") return {...defaultBindings};
    const merged = {...defaultBindings};
    for (const {id} of shortcutMeta) {
      const value = (raw as Record<string, unknown>)[id];
      if (typeof value === "string" && parseBinding(value)) merged[id] = value;
    }
    return merged;
  } catch { return {...defaultBindings}; }
}

export function saveBindings(bindings: Bindings) {
  try { localStorage.setItem(storageKey, JSON.stringify(bindings)); } catch {/* 存储不可用时只影响下次打开。 */}
}

export function resetBindings(): Bindings {
  try { localStorage.removeItem(storageKey); } catch {/* 同上。 */}
  return {...defaultBindings};
}

// 返回被两个以上动作占用的绑定串（规范化后比对，避免 "Alt+P" 与 "alt+p" 各占一份）。
export function conflicting(bindings: Bindings): string[] {
  const seen = new Map<string, ShortcutId>();
  const out: string[] = [];
  for (const {id} of shortcutMeta) {
    const binding = parseBinding(bindings[id]);
    if (!binding) continue;
    const key = formatBinding(binding);
    const owner = seen.get(key);
    if (owner && owner !== id && !out.includes(key)) out.push(key);
    else seen.set(key, id);
  }
  return out;
}