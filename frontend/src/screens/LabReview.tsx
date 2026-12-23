// 逐件盲评：统一 ModalSheet 承载匿名作品预览、三档判断与整批揭晓，首轮评价揭晓后锁定。
import {useEffect, useRef, useState} from "react";
import {Switch} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {Icon} from "../components/common/Icon";
import {StatusDot, type StatusTone} from "../components/common/Status";
import {ModalSheet} from "../components/overlays/ModalSheet";
import type {LabReviewItem, LabReviewState} from "../domain/labReview";
import {api, navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import "./lab.css";
import "./lab-report.css";

type Choice = "usable" | "needs-work" | "later";
const CHOICE_LABEL: Record<Choice, string> = {usable: "满意可用", "needs-work": "需修改", later: "稍后评"};
const TONE: Record<Choice, StatusTone> = {usable: "ok", "needs-work": "err", later: "warn"};
type AttemptPayload = {batchId: string; ticket: string; choice: Choice; selfMarked?: boolean; revision: string};

export default function LabReview({batchId}:{batchId:string}){
  const online = useAuthStore(state => state.connection === "online");
  const [view, setView] = useState<LabReviewState>();
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<string>();
  const [preview, setPreview] = useState<{ticket: string; url: string}>();
  const [previewError, setPreviewError] = useState("");
  const [previewReload, setPreviewReload] = useState(0);
  const [selfMarked, setSelfMarked] = useState(false);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const lastAttempt = useRef<AttemptPayload | undefined>(undefined);
  const frameKey = useRef(0);

  const back = () => navigate({screen: "lab"});

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    api.labReview(batchId, controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setView(next);
      setLoadError("");
      setCurrent(current => current && next.items.some(item => item.ticket === current) ? current : (next.progress.nextTicket ?? next.items[0]?.ticket));
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "读取失败");
    });
    return () => controller.abort();
  }, [batchId, online, reload]);

  const item = view?.items.find(row => row.ticket === current);

  useEffect(() => {
    setSelfMarked(item?.evaluation?.selfMarked === true);
    setActionError("");
    setConfirmReveal(false);
  }, [current, view?.revision, item]);

  useEffect(() => {
    if (!online || !current) return;
    let cancelled = false;
    setPreviewError("");
    api.labReviewPreviewTicket(batchId, current).then(result => {
      if (!cancelled) setPreview({ticket: current, url: result.url});
    }).catch(cause => { if (!cancelled) setPreviewError(cause instanceof Error ? cause.message : "无法预览这件作品"); });
    return () => { cancelled = true; };
  }, [batchId, current, online, previewReload]);

  const submit = async (payload: AttemptPayload) => {
    setBusy(true);
    setActionError("");
    lastAttempt.current = payload;
    try {
      const next = await api.labReviewEvaluate(payload);
      setView(next);
      setCurrent(next.progress.nextTicket ?? payload.ticket);
      setSelfMarked(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  };
  const choose = (choice: Choice) => {
    if (!view || !current || busy) return;
    void submit({batchId, ticket: current, choice, revision: view.revision, ...(selfMarked ? {selfMarked: true} : {})});
  };
  const reveal = async () => {
    if (!view || busy) return;
    if (!confirmReveal) { setConfirmReveal(true); return; }
    setBusy(true);
    setActionError("");
    try {
      const next = await api.labReviewReveal({batchId, confirm: true, revision: view.revision});
      setView(next);
      setConfirmReveal(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "揭晓失败");
    } finally {
      setBusy(false);
    }
  };
  const resetPreview = () => { frameKey.current += 1; setPreviewReload(value => value + 1); };

  const closeButton = <Button className="lab-sheet-x" aria-label="返回批次" title="返回批次" onClick={back}><Icon slot="ui.x"/></Button>;
  const shellHeader = <header className="lab-sheet-head lab-review-head">
    <strong className="lab-sheet-title">逐件盲评</strong>
    <span className="spacer"/>
    {item && <Button disabled={busy} onClick={resetPreview}>重置页面</Button>}
    {closeButton}
  </header>;

  const errorBar = actionError && <div className="lab-review-error" role="alert">
    <span>{actionError}</span>
    <Button disabled={busy} onClick={() => lastAttempt.current && void submit(lastAttempt.current)}>重试保存</Button>
    <Button disabled={busy} onClick={() => setReload(value => value + 1)}>刷新进度</Button>
  </div>;

  if (!view) {
    return <ModalSheet open onClose={back} className="lab-review-panel" label="逐件盲评">
      {shellHeader}
      <div className="lab-review-body lab-review-state">
        <p role="status">{loadError || (online ? "正在读取盲评…" : "连接中断，稍后自动重试")}</p>
        {loadError && <div className="lab-review-actions"><Button onClick={() => setReload(value => value + 1)}>重试加载</Button></div>}
      </div>
    </ModalSheet>;
  }

  const list = <div className="lab-review-strip" role="group" aria-label="匿名作品">
    {view.items.map((entry: LabReviewItem, index) => {
      const choice = entry.evaluation?.choice;
      return <Button key={entry.ticket} className={entry.ticket === current ? "on" : ""}
        aria-pressed={entry.ticket === current} onClick={() => setCurrent(entry.ticket)}>
        {choice && <StatusDot tone={TONE[choice]} label={CHOICE_LABEL[choice]}/>}
        {`第 ${index + 1} 件`}
      </Button>;
    })}
  </div>;

  if (view.total === 0) {
    return <ModalSheet open onClose={back} className="lab-review-panel" label="逐件盲评">
      {shellHeader}
      <div className="lab-review-body lab-review-state">
        <p role="status">{view.state === "revealed" ? "已揭晓：本批没有可评作品，已归入异常汇总。" : "本批没有可评作品，可回批次查看异常。"}</p>
        <p className="lab-muted lab-review-note">{view.note}</p>
        {view.state === "sealed" && <div className="lab-review-actions" role="group" aria-label="整批操作">
          <Button disabled={busy} variant="primary" onClick={() => void reveal()}>{confirmReveal ? "确认揭晓" : "整批揭晓"}</Button>
        </div>}
        {errorBar}
      </div>
    </ModalSheet>;
  }

  if (!item) {
    return <ModalSheet open onClose={back} className="lab-review-panel" label="逐件盲评">
      {shellHeader}
      <div className="lab-review-body lab-review-state">{list}{errorBar}<p role="status">没有更多作品</p></div>
    </ModalSheet>;
  }

  return <ModalSheet open onClose={back} className="lab-review-panel" label="逐件盲评">
    {shellHeader}
    <div className="lab-review-body">
      <div className="lab-review-statusline">
        <span className="lab-meta tabular">{`已评 ${view.progress.evaluated} · 稍后 ${view.progress.later} · 待评 ${view.progress.pending}`}</span>
        {view.state === "revealed"
          ? <span className="lab-muted" role="status">已揭晓，首轮评价已锁定。</span>
          : view.progress.remaining === 0
            ? <div className="lab-review-complete">
              <span className="lab-muted" role="status">本批已全部评完，可点上方作品返回改判。</span>
              <Button disabled={busy} variant="primary" onClick={() => void reveal()}>{confirmReveal ? "确认揭晓" : "整批揭晓"}</Button>
            </div>
            : null}
      </div>
      {list}
      <p className="lab-muted lab-review-note">{view.note}</p>
      <div className="lab-review-stage">
        {preview && preview.ticket === item.ticket
          ? <iframe key={`${item.ticket}:${preview.url}:${frameKey.current}`} className="lab-review-frame" title={`${item.title} · 匿名作品`} src={preview.url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
          : <p role="status" className="lab-review-wait">{previewError || "正在准备预览…"}</p>}
      </div>
      {previewError && <div className="lab-review-error" role="alert"><span>{previewError}</span><Button onClick={() => setPreviewReload(value => value + 1)}>重试预览</Button></div>}
      {errorBar}
      <div className="lab-review-title">
        <strong>{item.title}</strong>
        <p>{item.prompt}</p>
        <p className="muted">体验要点：{item.reviewPoints}</p>
        <div className="row lab-review-self">
          <Switch checked={selfMarked} onChange={setSelfMarked} label="本作品有自署名或模型标识"/>
          <span className="muted">本作品有自署名或模型标识</span>
        </div>
      </div>
      {view.state === "revealed" && view.revealed && <div className="lab-review-revealed" aria-label="揭晓结果">
        <strong>揭晓映射</strong>
        <ul>
          {view.revealed.items.map(row => <li key={row.ticket}>
            <span>{`第 ${row.order} 次 · ${row.sample} · ${row.title}`}</span>
            <StatusDot tone={TONE[row.choice]} label={CHOICE_LABEL[row.choice]}/>
            <span className="muted">{`${CHOICE_LABEL[row.choice]}${row.selfMarked ? " · 自署名" : ""}`}</span>
            {row.traceAvailable && <code>{row.trialId}</code>}
          </li>)}
        </ul>
      </div>}
      <div className="lab-review-actions" role="group" aria-label="评价作品">
        <Button disabled={busy || view.state === "revealed"} variant="primary" onClick={() => choose("usable")}>{CHOICE_LABEL.usable}</Button>
        <Button disabled={busy || view.state === "revealed"} onClick={() => choose("needs-work")}>{CHOICE_LABEL["needs-work"]}</Button>
        <Button disabled={busy || view.state === "revealed"} onClick={() => choose("later")}>{CHOICE_LABEL.later}</Button>
      </div>
    </div>
  </ModalSheet>;
}
