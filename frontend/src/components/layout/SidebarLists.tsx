import {useCallback,useEffect,useRef,useState} from "react";
import {api,navigate,recents} from "../../store/runtime";
import {setAlias,useAliasesStore} from "../../store/aliases";
import {useChatStore,useNavigationStore} from "../../store/stores";
import {useRequest} from "../../hooks/useRequest";
import type {SessionRow} from "../../domain/protocol";
import {SessionList} from "../../screens/NavigationScreens";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {PendingDetails,SessionMarks} from "../common/SessionMarks";

// 侧栏三段（自上而下）：最近会话（跨目录）、活跃目录（可起别名）、当前目录的会话。
export const RECENT_SESSION_LIMIT = 5;
// 跨目录会话列表要扫盘，慢的时候给个明确说法，别让用户对着空白猜。
const SLOW_AFTER_MS = 6000;
const fullPathKey = "pi-sidebar-full-path";

function readFullPath() {
  try {
    return localStorage.getItem(fullPathKey) === "1";
  } catch {
    return false;
  }
}

// 选了「完整路径」就显示真实路径；否则别名优先、没有别名用末段。纯函数，好测。
export function dirLabel(cwd: string, aliases: Record<string, string>, fullPath: boolean): string {
  if (fullPath) return cwd;
  const alias = aliases[cwd];
  if (alias) return alias;
  const trimmed = cwd.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || cwd;
}

// 三段都能折叠：折叠状态按 key 记在本地，刷新后保持。右侧的开关（别名/完整路径）不受折叠影响。
// 没存过时展开「最近会话」与「活跃目录」：打开抽屉第一眼要看到目录，而不是只剩标题。
const DEFAULT_OPEN = new Set(["recent", "dirs"]);
function readOpen(key: string): boolean {
  try {
    const saved = localStorage.getItem(`pi-sidebar-open:${key}`);
    if (saved !== null) return saved !== "0";
  } catch { /* 存储不可用就用默认值。 */ }
  return DEFAULT_OPEN.has(key);
}
/** 侧栏共用的一段：折叠走 0fr/1fr + opacity（不用 display:none），开关状态按 name 记住。 */
export function SidebarSection({title, action, children, name}: {title: string; action?: React.ReactNode; children: React.ReactNode; name: string}) {
  const [open, setOpen] = useState(() => readOpen(name));
  useEffect(() => { try { localStorage.setItem(`pi-sidebar-open:${name}`, open ? "1" : "0"); } catch { /* 存储不可用只影响下次打开。 */ } }, [name, open]);
  return <section className={`sidebar-section${open ? " open" : ""}`}>
    <header className="sidebar-section-head">
      <button type="button" className="sidebar-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon slot="ui.arrowRight" size={14} className="sidebar-caret"/>
        <span>{title}</span>
      </button>
      {action}
    </header>
    <div className="sidebar-section-body"><div className="sidebar-section-inner">{children}</div></div>
  </section>;
}

function RecentSessionRow({row}: {row: SessionRow}) {
  // The live status arrives per session; the row keeps its node and only these marks change.
  const live = useNavigationStore(s => s.statuses[row.path]);
  const active = useChatStore(s => s.session?.sessionFile === row.path);
  const cwd = row.cwd;
  const pending=live?live.pending:row.pending;
  return <div className="recent-item"><button type="button" className="nav-row session-row" data-path={row.path} aria-current={active ? "page" : undefined} disabled={!cwd}
    onClick={() => cwd && navigate({screen: "chat", target: {cwd, sessionFile: row.path}})}>
    <Icon slot="ui.chat" size={16}/>
    <span className="session-copy">
      <strong>{row.name || row.firstMessage.trim().replace(/\s+/g, " ") || "新会话"}</strong>
      <small>{row.cwd?.replace(/\/+$/, "") ?? ""}</small>
    </span>
    <SessionMarks hideBadge phase={live?.phase ?? row.phase ?? (row.running ? "running" : row.interrupted ? "interrupted" : "ended")}/>
  </button><PendingDetails key={pending?"present":"empty"} pending={pending}/></div>;
}

export function RecentSessions() {
  const revision = useNavigationStore(s => s.listRevision);
  const [retry, setRetry] = useState(0);
  const [slow, setSlow] = useState(false);
  // 跨目录列表要扫盘，卡住时给个明确的超时错误，而不是永远"正在加载"
  const loader = useCallback((signal: AbortSignal) => new Promise<{sessions:SessionRow[]}>((resolve, reject) => {
    const controller = new AbortController();
    const forward = () => controller.abort();
    signal.addEventListener("abort", forward);
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("会话列表加载超时（会话很多时会慢一些）"));
    }, 15000);
    api.sessions(undefined, controller.signal, RECENT_SESSION_LIMIT * 2)
      .then(data => { clearTimeout(timer); resolve(data); }, error => { clearTimeout(timer); reject(error); })
      .finally(() => signal.removeEventListener("abort", forward));
  }), []);
  const {data, error, loading} = useRequest(loader, revision + retry,true);
  const rows = [...(data?.sessions ?? [])].sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified)).slice(0, RECENT_SESSION_LIMIT);
  // 超过 SLOW_AFTER_MS 还没回来就把"正在加载"换成明确的慢提示
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    if (!loading) { setSlow(false); return; }
    setSlow(false);
    timer.current = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [loading]);
  return <SidebarSection title="最近会话" name="recent">
    {loading && !rows.length && <p className="muted sidebar-note">{slow ? "会话列表还在加载（会话很多时会慢一些）…" : "正在加载…"}</p>}
    {!loading && error && <div className="sidebar-note sidebar-error" role="alert">
      <span>加载失败：{error}</span>
      <button className="ui-btn" onClick={() => setRetry(n => n + 1)}>重试</button>
    </div>}
    {!loading && !error && !rows.length && <p className="muted sidebar-note">还没有会话。</p>}
    <div className="row-list">{rows.map(row => <RecentSessionRow key={row.path} row={row}/>)}</div>
  </SidebarSection>;
}

export function RecentDirs({current}: {current?: string}) {
  const aliases = useAliasesStore(s => s.aliases);
  const [fullPath, setFullPath] = useState(readFullPath);
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState("");
  useEffect(() => { try { localStorage.setItem(fullPathKey, fullPath ? "1" : "0"); } catch { /* 存储不可用只影响下次打开。 */ } }, [fullPath]);
  const dirs = recents();
  const commit = (cwd: string) => {
    setAlias(cwd, draft);
    setEditing(undefined);
  };
  return <SidebarSection title="活跃目录" name="dirs" action={<div className="sidebar-seg" role="group" aria-label="目录显示方式">
    <button type="button" aria-pressed={!fullPath} onClick={() => setFullPath(false)}>别名</button>
    <button type="button" aria-pressed={fullPath} onClick={() => setFullPath(true)}>完整路径</button>
  </div>}>
    {!dirs.length && <p className="muted sidebar-note">还没有打开过目录。</p>}
    <div className="row-list">{dirs.map(cwd => {
      const alias = aliases[cwd];
      // 编辑态：整行换成输入框，回车/失焦保存，Esc 取消，清空即删除别名
      if (editing === cwd) return <form className="nav-row dir-row editing" key={cwd} onSubmit={event => { event.preventDefault(); commit(cwd); }}>
        <Icon slot="ui.folder" size={16}/>
        <input className="dir-alias-input" autoFocus aria-label={`${cwd} 的别名`} value={draft} placeholder={dirLabel(cwd, aliases, false)}
          onChange={event => setDraft(event.target.value)} onBlur={() => commit(cwd)}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setEditing(undefined); } }}/>
      </form>;
      return <div className={`nav-row dir-row${cwd === current ? " current" : ""}`} key={cwd}>
        <Icon slot="ui.folder" size={16}/>
        <button type="button" className="dir-go" title={cwd} onClick={() => navigate({screen: "sessions", cwd})}>
          <span className="dir-name">{dirLabel(cwd, aliases, fullPath)}</span>
          {alias && !fullPath && <small className="dir-path">{cwd}</small>}
        </button>
        <IconButton type="button" className="dir-alias" aria-label={`给 ${dirLabel(cwd, aliases, false)} 起别名`} title="起别名"
          onClick={() => { setDraft(alias ?? ""); setEditing(cwd); }}><Icon slot="ui.themeEdit" size={15}/></IconButton>
      </div>;
    })}</div>
  </SidebarSection>;
}

export function SidebarLists({cwd}: {cwd?: string}) {
  const aliases = useAliasesStore(s => s.aliases);
  return <div className="sidebar-lists">
    <RecentSessions/>
    <RecentDirs current={cwd}/>
    {cwd && <SidebarSection title={`当前目录 · ${dirLabel(cwd, aliases, false)}`} name="current">
      <SessionList cwd={cwd} compact/>
    </SidebarSection>}
  </div>;
}