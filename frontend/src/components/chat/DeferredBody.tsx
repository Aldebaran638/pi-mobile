// 历史大项正文按需加载：只有展开/点击时才请求完整条目，原地按 historyId 水合，不更换组件皮肤。
import {useCallback,useRef,useState} from "react";
import {api} from "../../store/runtime";
import {updateChat} from "../../store/receive";
import {useChatStore} from "../../store/stores";
import {Icon} from "../common/Icon";

export type DeferredPhase = "idle" | "loading" | "error";
export const deferredSize = (bytes?: number) => {
  if (bytes === undefined || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export function useDeferredBody(historyId: string | undefined, sessionFile: string | undefined, deferred: boolean | undefined) {
  const [phase, setPhase] = useState<DeferredPhase>("idle");
  const busy = useRef(false);
  const load = useCallback(async () => {
    if (!deferred || !historyId || busy.current) return;
    if (!sessionFile) { setPhase("error"); return; }
    busy.current = true;
    setPhase("loading");
    try {
      const data = await api.historyItem(sessionFile, historyId);
      if (useChatStore.getState().session?.sessionFile === sessionFile) updateChat({type: "hydrate", item: data.item});
      setPhase("idle");
    } catch {
      setPhase("error");
    } finally {
      busy.current = false;
    }
  }, [deferred, historyId, sessionFile]);
  return {phase, load};
}

export function DeferredBodyStatus({phase, bytes, onRetry}:{phase: DeferredPhase; bytes?: number; onRetry: () => void}) {
  return <div className="body-deferred" role="status">
    {phase === "loading" ? <><span className="load-dot"/> 正在加载完整内容…</> :
      phase === "error" ? <button type="button" className="expand-btn" onClick={onRetry}>加载失败 · 重试</button> :
        <>完整内容待加载{bytes !== undefined ? <span className="deferred-size">{deferredSize(bytes)}</span> : null}</>}
  </div>;
}

export function LoadBodyButton({historyId, sessionFile, bytes, label = "完整内容"}:{
  historyId?: string;
  sessionFile?: string;
  bytes?: number;
  label?: string;
}) {
  const {phase, load} = useDeferredBody(historyId, sessionFile, true);
  return <button type="button" className="body-load-row" disabled={phase === "loading"} onClick={() => void load()}>
    <Icon slot="ui.doc" size={14}/>
    <span>{phase === "loading" ? "正在加载…" : phase === "error" ? "加载失败 · 重试" : `加载${label} · ${deferredSize(bytes)}`}</span>
  </button>;
}
