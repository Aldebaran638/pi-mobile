import {useEffect,useRef,useState} from "react";
import {ListRow,SegmentedControl} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {StatusDot,type StatusTone} from "../components/common/Status";
import {ModalSheet} from "../components/overlays/ModalSheet";
import type {LabAttempt,LabBatch,LabBatchActionState,LabBatchesState} from "../domain/apps";
import {api,navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import "./screens.css";
import "./lab.css";

type Filter="all"|"active"|"ended";
const PHASE_LABEL:Record<LabAttempt["phase"],string>={"preparing":"准备","running":"运行","freezing":"封存","checking":"检查","done":"完成","failed":"失败","cancelled":"已取消"};
const PHASE_TONE:Record<LabAttempt["phase"],StatusTone>={preparing:"muted",running:"active",freezing:"warn",checking:"warn",done:"ok",failed:"err",cancelled:"muted"};
const ACTIVE_STATUS:LabBatch["status"][]=["created","running","paused"];

function bytes(value:number){
  if(value<1024)return `${value} B`;
  if(value<1024*1024)return `${(value/1024).toFixed(1)} KB`;
  return `${(value/(1024*1024)).toFixed(1)} MB`;
}

export default function LabBatches(){
  const online=useAuthStore(s=>s.connection==="online");
  const [data,setData]=useState<LabBatchesState>();
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [filter,setFilter]=useState<Filter>("all");
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [confirmCleanup,setConfirmCleanup]=useState<string>();
  const [preview,setPreview]=useState<{title:string;url:string;nonce:number}>();
  const listRef=useRef<HTMLDivElement>(null);

  // Reconnect and manual refresh only re-read the snapshot; filter and scroll stay untouched.
  useEffect(()=>{
    if(!online)return;
    const controller=new AbortController();
    api.labBatches(controller.signal).then(next=>{
      if(controller.signal.aborted)return;
      setData(next);setError("");
    }).catch(cause=>{
      if(controller.signal.aborted)return;
      setError(cause instanceof Error?cause.message:"读取批次失败");
    });
    return ()=>controller.abort();
  },[online,revision]);

  const batches=data?.batches??[];
  const activeCount=batches.filter(batch=>ACTIVE_STATUS.includes(batch.status)).length;
  const shown=batches.filter(batch=>filter==="all"||(filter==="active"?ACTIVE_STATUS.includes(batch.status):!ACTIVE_STATUS.includes(batch.status)));

  const run=async(action:Parameters<typeof api.labBatchAction>[0],done:(result:LabBatchActionState)=>string)=>{
    setBusy(true);
    try{
      const result=await api.labBatchAction(action);
      setData({batches:result.batches,storage:result.storage});
      setMessage(done(result));setError("");
      setConfirmCleanup(undefined);
    }catch(cause){setError(cause instanceof Error?cause.message:"操作失败");}
    finally{setBusy(false);}
  };

  const rate=(batch:LabBatch,attempt:LabAttempt)=>{
    const next=attempt.rating.state==="rated"?"unrated":"rated";
    void run({action:"rate",batchId:batch.batchId,attemptId:attempt.id,state:next},()=>next==="rated"?"已记为可评":"已取消评价");
  };
  const copy=(batch:LabBatch)=>void run({action:"copy",batchId:batch.batchId},result=>`已复制为 ${result.batch?.batchId??"新批次"}`);
  const openReview=async(batch:LabBatch)=>{
    setBusy(true);
    try{await api.labReviewSeal(batch.batchId);setError("");navigate({screen:"lab-review",batchId:batch.batchId});}
    catch(cause){setError(cause instanceof Error?cause.message:"封批失败");}
    finally{setBusy(false);}
  };
  const openPreview=async(attempt:LabAttempt)=>{
    if(!attempt.trialId)return;
    setBusy(true);
    try{
      const ticket=await api.labPreviewTicket(attempt.trialId);
      setPreview({title:`${attempt.sample} · 第 ${attempt.repeatIndex+1} 次`,url:ticket.url,nonce:0});
      setError("");
    }catch(cause){setError(cause instanceof Error?cause.message:"无法预览");}
    finally{setBusy(false);}
  };
  const cleanup=(batch:LabBatch)=>{
    if(confirmCleanup!==batch.batchId){setConfirmCleanup(batch.batchId);setMessage("再点一次确认清理；被其他批次引用的共享成果会保留");return;}
    void run({action:"cleanup",batchId:batch.batchId,confirm:true},result=>{
      const kept=result.cleanup?.keptShared.length??0;
      return `已清理 ${batch.batchId}，释放 ${bytes(result.cleanup?.freedBytes??0)}${kept?`，保留共享成果 ${kept} 项`:""}`;
    });
  };

  return <section className="lab-batches" aria-label="实验批次">
    <header className="lab-batch-head">
      <h2>批次</h2>
      <span className="muted">存储占用 {data?bytes(data.storage.totalBytes):"—"}</span>
      <Button disabled={busy||!online} onClick={()=>setRevision(value=>value+1)}>刷新</Button>
    </header>
    <SegmentedControl label="批次筛选" value={filter} onChange={setFilter} options={[
      {value:"all",text:"全部",count:batches.length},
      {value:"active",text:"进行中",count:activeCount},
      {value:"ended",text:"已结束",count:batches.length-activeCount},
    ]}/>
    {error&&<p className="error" role="status">{error}</p>}
    {message&&<p role="status">{message}</p>}
    <div className="lab-batch-list" ref={listRef}>
      {!data&&<p className="muted">{online?"正在读取批次…":"连接中断，批次只读预览暂不可用"}</p>}
      {data&&shown.length===0&&<p className="muted">没有符合条件的批次</p>}
      {shown.map(batch=>{
        const ended=batch.attempts.filter(attempt=>attempt.phase==="done"||attempt.phase==="failed");
        const rated=ended.filter(attempt=>attempt.rating.state==="rated").length;
        return <article className="practice-card lab-batch-card" key={batch.batchId} data-status={batch.status}>
          <ListRow title={batch.batchId} subtitle={`${batch.status} · ${batch.attempts.length} 次 · 已评 ${rated}/${ended.length}${batch.sourceBatchId?` · 来源 ${batch.sourceBatchId}`:""}`}/>
          <ul className="lab-attempt-list">
            {batch.attempts.map(attempt=><li className="lab-attempt" data-phase={attempt.phase} key={attempt.id}>
              <StatusDot tone={PHASE_TONE[attempt.phase]} label={PHASE_LABEL[attempt.phase]}/>
              <span className="lab-attempt-name">{attempt.sample} · 第 {attempt.repeatIndex+1} 次 · {PHASE_LABEL[attempt.phase]}{attempt.rating.state==="rated"?" · 已评":""}</span>
              {(attempt.phase==="done"||attempt.phase==="failed")&&<span className="lab-attempt-actions">
                {attempt.trialId&&<Button disabled={busy} onClick={()=>void openPreview(attempt)}>预览</Button>}
                <Button disabled={busy} onClick={()=>rate(batch,attempt)}>{attempt.rating.state==="rated"?"取消评价":"评为可评"}</Button>
              </span>}
            </li>)}
          </ul>
          {batch.pauseReason&&<p className="muted">{batch.pauseReason}</p>}
          <div className="row">
            <Button disabled={busy} onClick={()=>void openReview(batch)}>逐件盲评</Button>
            <Button disabled={busy} onClick={()=>navigate({screen:"lab-report",batchId:batch.batchId})}>成绩报告</Button>
            <Button disabled={busy} onClick={()=>copy(batch)}>复制再跑</Button>
            <Button disabled={busy} onClick={()=>cleanup(batch)}>{confirmCleanup===batch.batchId?"确认清理":"清理"}</Button>
          </div>
        </article>;
      })}
    </div>
    <ModalSheet open={!!preview} onClose={()=>setPreview(undefined)} className="lab-preview-panel" overlayClassName="lab-preview-overlay" label="作品预览">
      <header className="lab-preview-head">
        <strong>{preview?.title}</strong>
        <Button disabled={!preview} onClick={()=>setPreview(current=>current?{...current,nonce:current.nonce+1}:current)}>重置</Button>
        <Button onClick={()=>setPreview(undefined)}>关闭</Button>
      </header>
      {preview&&<iframe key={preview.nonce} className="lab-preview-frame" title={preview.title} src={preview.url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>}
    </ModalSheet>
  </section>;
}
