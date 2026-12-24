// 快捷键绑定与 pi-mobile 项目目录下的 shortcuts.json 之间的读写。
// 前后端各有一份同样的键名白名单：文件是人为可编辑的，属于信任边界。
import fs from "node:fs";
import path from "node:path";

export const SHORTCUT_IDS = ["abort", "cyclePermission", "togglePlan", "refresh", "queueSend", "steerSend"] as const;
export type ShortcutId = (typeof SHORTCUT_IDS)[number];
export type Bindings = Record<string, string>;

export const DEFAULT_BINDINGS: Bindings = {
  abort: "Escape",
  cyclePermission: "Shift+Tab",
  togglePlan: "Alt+P",
  refresh: "Alt+R",
  queueSend: "Ctrl+Enter",
  steerSend: "Ctrl+Shift+Enter",
};

const MODIFIERS = new Set(["ctrl", "control", "meta", "cmd", "command", "alt", "shift"]);
// "Ctrl+Shift+Enter" / "Escape"：修饰键任意顺序、主键必须有一个。
export function validBinding(value: string): boolean {
  const parts = value.split("+").map((part) => part.trim().toLowerCase()).filter(Boolean);
  const key = parts.pop();
  if (!key || MODIFIERS.has(key)) return false;
  return parts.every((part) => MODIFIERS.has(part));
}

// 只收白名单键与合法绑定串，其余回退默认值；文件被手改坏也不会让前端崩。
export function normalizeBindings(raw: unknown): Bindings {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Bindings = { ...DEFAULT_BINDINGS };
  for (const id of SHORTCUT_IDS) {
    const value = source[id];
    if (typeof value === "string" && validBinding(value)) out[id] = value;
  }
  return out;
}

export class ShortcutStore {
  private file: string;
  private cache: Bindings;

  constructor(file: string) {
    this.file = file;
    this.cache = this.read();
  }

  get current(): Bindings {
    return this.cache;
  }

  private read(): Bindings {
    try {
      if (!fs.existsSync(this.file)) return { ...DEFAULT_BINDINGS };
      return normalizeBindings(JSON.parse(fs.readFileSync(this.file, "utf8")));
    } catch {
      return { ...DEFAULT_BINDINGS };
    }
  }

  // 先写临时文件再 rename：进程中途被杀不会留下半截 JSON。
  save(raw: unknown): Bindings {
    const next = normalizeBindings(raw);
    this.cache = next;
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`);
    fs.renameSync(tmp, this.file);
    return next;
  }
}
