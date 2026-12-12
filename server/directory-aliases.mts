// 目录别名：项目根目录下 directories.json 里的 {"aliases": {"/path": "别名"}}。
// 侧栏「活跃目录」优先显示别名；文件可手改，属于信任边界。
import fs from "node:fs";
import path from "node:path";

export type Aliases = Record<string, string>;

const ALIAS_MAX = 60;
const PATH_MAX = 4096;
// POSIX 绝对路径或 Windows 盘符路径（C:\ / C:/），Windows 上跑的实例也要能起别名。
const ABSOLUTE = /^(\/|[a-zA-Z]:[\\/])/;

export class AliasStore {
  private file: string;
  private cache: Aliases;

  constructor(file: string) {
    this.file = file;
    this.cache = this.read();
  }

  get current(): Aliases {
    return this.cache;
  }

  private read(): Aliases {
    try {
      if (!fs.existsSync(this.file)) return {};
      const raw: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return normalizeAliases(raw && typeof raw === "object" ? (raw as { aliases?: unknown }).aliases : undefined);
    } catch {
      return {};
    }
  }

  // alias 为空串 / null 表示删除该目录的别名。
  set(cwd: unknown, alias: unknown): Aliases {
    const dir = typeof cwd === "string" ? cwd.trim() : "";
    if (!dir || dir.length > PATH_MAX || !ABSOLUTE.test(dir)) throw new Error("目录必须是绝对路径");
    const next: Aliases = { ...this.cache };
    const name = typeof alias === "string" ? alias.trim() : "";
    if (!name) delete next[dir];
    else next[dir] = name.slice(0, ALIAS_MAX);
    this.cache = next;
    this.persist();
    return next;
  }

  private persist(): void {
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify({ aliases: this.cache }, null, "\t")}\n`);
    fs.renameSync(tmp, this.file);
  }
}

export function normalizeAliases(raw: unknown): Aliases {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Aliases = {};
  for (const [cwd, alias] of Object.entries(source)) {
    if (cwd.length > PATH_MAX || !ABSOLUTE.test(cwd)) continue;
    if (typeof alias !== "string") continue;
    const name = alias.trim();
    if (name) out[cwd] = name.slice(0, ALIAS_MAX);
  }
  return out;
}
