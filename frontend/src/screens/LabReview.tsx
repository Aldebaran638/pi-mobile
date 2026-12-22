import {useEffect,useRef,useState} from "react";
import {Switch} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {StatusDot,type StatusTone} from "../components/common/Status";
import {PageStage} from "../components/layout/PageStage";
import type {LabReviewItem,LabReviewState} from "../domain/labReview";
import {api,navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import "./screens.css";
import "./lab.css";

type Choice="usable"|"needs-work"|"later";
const CHOICE_LABEL:Record<Choice,string>={usable:"满意，可直接用","needs-work":"不满意，需要修改",later:"稍后评"};
const TONE:Record<Choice,StatusTone>={usable:"ok","needs-work":"err",later:"warn"};
type AttemptPayload={batchId:string;ticket:string;choice:Choice;selfMarked?:boolean;revision:string};

export default function LabReview({batchId}:{batchId:string}){
  const online=useAuthStore(s=>s.connection==="online");
  const [view,setView]=useState<LabReviewState>();
  const [loadError,setLoadError]=useState("");
  const [actionError,setActionError]=useState("");
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [current,setCurrent]=useState<string>();
  const [preview,setPreview]=useState<{ticket:string;url:string}>();
  const [previewError,setPreviewError]=useState("");
  const [previewReload,setPreviewReload]=useState(0);
  const [selfMarked,setSelfMarked]=useState(false);
  const lastAttempt=useRef<AttemptPayload|undefined>(undefined);
  const frameKey=useRef(0);

  useEffect(()=>{
    if(!online)return;
    const controller=new AbortController();
    api.labReview(batchId,controller.signal).then(next=>{
      if(controller.signal.aborted)return;
      setView(next);setLoadError("");
      setCurrent(current=>current&&next.items.some(item=>item.ticket===current)?current:(next.progress.nextTicket??next.items[0]?.ticket));
    }).catch(cause=>{if(!controller.signal.aborted)setLoadError(cause instanceof Error?cause.message:"读取失败");});
    return ()=>controller.abort();
  },[batchId,online,reload]);

  const item=view?.items.find(row=>row.ticket===current);
  useEffect(()=>{
    setSelfMarked(item?.evaluation?.selfMarked===true);
    setActionError("");
  },[current,view?.revision]);

  useEffect(()=>{
    if(!online||!current)return;
    let cancelled=false;
    setPreviewError("");
    api.labReviewPreviewTicket(batchId,current).then(result=>{
      if(!cancelled)setPreview({ticket:current,url:result.url});
    }).catch(cause=>{if(!cancelled)setPreviewError(cause instanceof Error?cause.message:"无法预览这件作品");});
    return ()=>{cancelled=true;};
  },[batchId,current,online,previewReload]);

  const submit=async(payload:AttemptPayload)=>{
    setBusy(true);setActionError("");lastAttempt.current=payload;
    try{
      const next=await api.labReviewEvaluate(payload);
      setView(next);
      setCurrent(next.progress.nextTicket??payload.ticket);
      setSelfMarked(false);
    }catch(cause){setActionError(cause instanceof Error?cause.message:"保存失败，请重试");}
    finally{setBusy(false);}
  };
  const choose=(choice:Choice)=>{
    if(!view||!current||busy)return;
    void submit({batchId,ticket:current,choice,revision:view.revision,...(selfMarked?{selfMarked:true}:{})});
  };
  const resetPreview=()=>{frameKey.current+=1;setPreviewReload(value=>value+1);};

  const header=<header className="lab-review-head">
    <Button onClick={()=>navigate({screen:"lab"})}>返回批次</Button>
    <strong>逐件盲评</strong>
    {view&&<span className="muted tabular">{`已评 ${view.progress.evaluated} · 稍后 ${view.progress.later} · 待评 ${view.progress.pending}`}</span>}
    <span className="spacer"/>
    {item&&<Button onClick={resetPreview}>重置页面</Button>}
  </header>;

  if(!view){
    return <PageStage id="lab-review" className="lab-review-page">
      {header}
      <p role="status">{loadError||(online?"正在读取盲评…":"连接中断，稍后自动重试")}</p>
      {loadError&&<div className="row"><Button onClick={()=>setReload(v=>v+1)}>重试加载</Button></div>}
    </PageStage>;
  }

  if(view.total===0){
    return <PageStage id="lab-review" className="lab-review-page">
      {header}
      <p role="status">本批没有可评作品，可回批次查看异常。</p>
      <p className="muted lab-review-note">{view.note}</p>
    </PageStage>;
  }

  const list=<div className="lab-review-strip" role="group" aria-label="匿名作品">
    {view.items.map((entry:LabReviewItem,index)=>{
      const choice=entry.evaluation?.choice;
      return <Button key={entry.ticket} className={entry.ticket===current?"on":""}
        aria-pressed={entry.ticket===current} onClick={()=>setCurrent(entry.ticket)}>
        {choice&&<StatusDot tone={TONE[choice]} label={CHOICE_LABEL[choice]}/>}
        {`第 ${index+1} 件`}
      </Button>;
    })}
  </div>;

  const note=<p className="muted lab-review-note">{view.note}</p>;
  const errorBar=actionError&&<div className="lab-review-error" role="alert">
    <span>{actionError}</span>
    <Button onClick={()=>lastAttempt.current&&void submit(lastAttempt.current)}>重试保存</Button>
    <Button onClick={()=>setReload(v=>v+1)}>刷新进度</Button>
  </div>;

  if(!item){
    return <PageStage id="lab-review" className="lab-review-page">{header}{list}{errorBar}<p role="status">没有更多作品</p></PageStage>;
  }

  return <PageStage id="lab-review" className="lab-review-page">
    {header}
    {view.progress.remaining===0&&<p className="muted" role="status">本批已全部评完，可点上方作品返回改判。</p>}
    {list}
    {note}
    <div className="lab-review-stage">
      {preview&&preview.ticket===item.ticket
        ? <iframe key={`${item.ticket}:${preview.url}:${frameKey.current}`} className="lab-review-frame" title={`${item.title} · 匿名作品`} src={preview.url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
        : <p role="status" className="lab-review-wait">{previewError||"正在准备预览…"}</p>}
    </div>
    {previewError&&<div className="lab-review-error" role="alert"><span>{previewError}</span><Button onClick={()=>setPreviewReload(v=>v+1)}>重试预览</Button></div>}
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
    <div className="lab-review-actions" role="group" aria-label="评价作品">
      <Button disabled={busy} variant="primary" onClick={()=>choose("usable")}>{CHOICE_LABEL.usable}</Button>
      <Button disabled={busy} onClick={()=>choose("needs-work")}>{CHOICE_LABEL["needs-work"]}</Button>
      <Button disabled={busy} onClick={()=>choose("later")}>{CHOICE_LABEL.later}</Button>
    </div>
  </PageStage>;
}
