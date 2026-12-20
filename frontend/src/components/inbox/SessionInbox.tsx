import {useEffect,useRef} from "react";
import type {Dialog} from "../../domain/protocol";
import {groupByRequirement} from "../../domain/inbox";
import {send} from "../../store/runtime";
import {useChatStore,useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {ModalSheet} from "../overlays/ModalSheet";
import {IconButton} from "../../components/common/IconButton";
import "./inbox.css";

function dialogLabel(dialog:Dialog){
  if(dialog.permission)return "待确认权限";
  if(dialog.type==="ui-select"&&(dialog.execution||dialog.title==="Review the proposed plan"))return "待审阅计划";
  if(dialog.type==="ui-question")return dialog.canDefer?"正在回答后台问题":"待回答问题";
  return "待处理对话框";
}

export function QuestionBar({open}:{open:()=>void}){
  const count=useOverlayStore(s=>s.questions.length);
  const dialog=useOverlayStore(s=>s.dialog);
  if(!count||dialog)return null;
  return <button className="question-bar read-width" onClick={open}>
    <strong aria-live="polite">待回答 {count}</strong><span className="spacer"/>会话待办<Icon slot="ui.arrowRight" size={16}/>
  </button>;
}

export function SessionInbox({sessionFile,close,tasks,terminal}:{sessionFile:string;close:()=>void;tasks:()=>void;terminal:(id:string)=>void}){
  const board=useChatStore(s=>s.board);
  const questions=useOverlayStore(s=>s.questions);
  const dialog=useOverlayStore(s=>s.dialog);
  const terminals=useOverlayStore(s=>s.terminals).filter(item=>item.commandState==="running");
  const work=board?[...board.steps,...board.project].filter(item=>item.status==="blocked"||item.status==="active"):[];
  const run=board?.run;
  const showTasks=work.length>0||run?.state==="running"||run?.state==="paused";
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{panel.current?.focus();},[]);
  const batches=new Set(questions.flatMap(item=>item.batch?[item.batch]:[])).size;
  const current=dialog?.type==="ui-question"?dialog.questionId:undefined;
  return <ModalSheet open onClose={close} overlayClassName="inbox-overlay" className="session-inbox" label="会话待办" panelRef={panel} tabIndex={-1}
    onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();close();}}}>
      <header className="modal-header"><strong>会话待办</strong><span className="spacer"/>
        <IconButton aria-label="关闭待办" onClick={close}><Icon slot="ui.x"/></IconButton></header>
      <div className="inbox-list">
        <h3>需要你决定 · {questions.length + (dialog ? 1 : 0)}</h3>
        {dialog&&<button className="inbox-item" onClick={close}><strong>{dialogLabel(dialog)}</strong><span>返回聊天查看</span></button>}
        <h3>后台问题 · {questions.length}{batches>0&&` 题 · ${batches} 批`}</h3>
        {!questions.length&&<p>当前会话没有待回答的后台问题。</p>}
        {questions.map(item=><button key={item.id} className="inbox-item" disabled={!!dialog&&current!==item.id} onClick={()=>{
          if(current===item.id||send({type:"question-open",sessionFile,id:item.id}))close();
        }}><span>{item.question}</span><small>{current===item.id?"回答中":item.deferred?"已暂存":"待回答"}</small></button>)}
        {showTasks&&<><h3>任务清单</h3>
          <button className="inbox-item" onClick={tasks}><span>{run?.state==="running"||run?.state==="paused"?run.reason:"查看任务"}</span><Icon slot="ui.arrowRight" size={16}/></button>
          {groupByRequirement(work, board?[...board.project,...board.steps]:[]).map(group=><>
            <h4 key={group.key} className="inbox-group">{group.label}</h4>
            {group.rows.map(item=><button key={item.id} className="inbox-item" onClick={tasks}><span>{item.id} · {item.text}</span><small>{item.status==="active"?"进行中":"阻塞"}</small></button>)}
          </>)}
        </>}
        {terminals.length>0&&<><h3>后台终端</h3>{terminals.map(item=><button key={item.id} className="inbox-item" onClick={()=>terminal(item.id)}>
          <span>{item.name}</span><small>运行中</small></button>)}</>}
      </div>
  </ModalSheet>;
}
