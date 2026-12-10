import {useState,type FormEvent} from "react";
import type {ClientMessage,Dialog,QuestionAnswer} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {useOverlayStore} from "../../store/stores";
import {MarkdownView} from "../common/MarkdownView";
import {Icon} from "../common/Icon";

function DialogContent({dialog}:{dialog:Dialog}){
  const {id,sessionFile}=dialog;
  const question=dialog.type==="ui-question"?dialog:undefined;
  const [answer,setAnswer]=useState(()=>dialog.type==="ui-editor"?dialog.prefill??"":question?.draft?.customAnswer??"");
  const [choice,setChoice]=useState<number[]>(()=>question?.draft?.selectedOptions??[]);
  const [own,setOwn]=useState(!!question?.draft?.customAnswer);
  function respond(message:ClientMessage){if(send(message))useOverlayStore.setState(s=>s.dialog===dialog?{dialog:undefined}:{});}
  function questionAnswer(status:QuestionAnswer["status"],options=choice){
    const custom=answer.trim(), labels=options.flatMap(index=>question?.options?.[index]?.label??[]);
    const text=[...labels,...(custom?[custom]:[])].join("\n");
    respond({type:"ui-question-answer",id,sessionFile,answer:status==="deferred"?{status,draft:{selectedOptions:options,customAnswer:custom,text}}:{status,answer:text||undefined,options,option:options.length===1?options[0]:undefined,customAnswer:custom||undefined}});
  }
  const cancel=()=>{
    if(question){questionAnswer("cancelled");return;}
    respond({type:dialog.type==="ui-select"?"ui-select-answer":dialog.type==="ui-confirm"?"ui-confirm-answer":dialog.type==="ui-editor"?"ui-editor-answer":"ui-input-answer",id,sessionFile});
  };
  const submit=(event:FormEvent)=>{
    event.preventDefault();
    if(question){if(answer.trim()||choice.length)questionAnswer("answered");}
    else if(dialog.type==="ui-input"||dialog.type==="ui-editor")respond({type:dialog.type==="ui-editor"?"ui-editor-answer":"ui-input-answer",id,sessionFile,value:answer});
  };
  return <section className="pending-dialog read-width" id="pending-dialog" role="dialog" aria-label="交互问题" onKeyDown={event=>{if(event.key==="Escape")cancel();}}>
    <header className="modal-header"><strong>{dialog.type==="ui-question"?dialog.question:dialog.title}</strong><span className="spacer"/><button className="icon-btn" aria-label="关闭" onClick={cancel}><Icon slot="ui.x"/></button></header>
    <div className="dialog-body">
      {dialog.type==="ui-select"&&dialog.options.map((value,i)=><button key={i} className="ui-btn dialog-opt" onClick={()=>respond({type:"ui-select-answer",sessionFile,id,value})}>{value}</button>)}
      {dialog.type==="ui-confirm"&&<><MarkdownView source={dialog.message} sessionFile={sessionFile??""}/><div className="page-actions"><button className="ui-btn primary" onClick={()=>respond({type:"ui-confirm-answer",sessionFile,id,value:true})}>确认</button><button className="ui-btn" onClick={()=>respond({type:"ui-confirm-answer",sessionFile,id,value:false})}>取消</button></div></>}
      {(dialog.type==="ui-input"||dialog.type==="ui-editor"||question)&&<form onSubmit={submit} className="dialog-form">
        {question?.options?.map((option,i)=><button key={i} className="ui-btn dialog-opt" type="button" aria-pressed={choice.includes(i)} onClick={()=>{
          if(question.multiSelect)setChoice(choice.includes(i)?choice.filter(index=>index!==i):[...choice,i]);else questionAnswer("answered",[i]);
        }}><strong>{option.label}</strong>{option.description&&<small>{option.description}</small>}</button>)}
        {question&&!!question.options?.length&&!own&&<button className="ui-btn" type="button" onClick={()=>setOwn(true)}>自定义回答</button>}
        {dialog.type==="ui-editor"?<textarea rows={6} className="ui-input" aria-label="编辑内容" value={answer} onChange={event=>setAnswer(event.target.value)}/>:(dialog.type==="ui-input"||question&&(!question.options?.length||own))&&<input className="ui-input" aria-label="回答" placeholder={dialog.type==="ui-input"?dialog.placeholder:undefined} value={answer} onChange={event=>setAnswer(event.target.value)}/>}
        <div className="page-actions">
          <button className="ui-btn primary" type="submit" disabled={!!question&&!choice.length&&!answer.trim()}>提交</button>
          {question?.canDefer&&<button className="ui-btn" type="button" onClick={()=>questionAnswer("deferred")}>稍后回答</button>}
          {question&&<button className="ui-btn" type="button" onClick={()=>questionAnswer("skipped")}>跳过</button>}
        </div>
      </form>}
    </div>
  </section>;
}
export function PendingDialog(){
  const dialog=useOverlayStore(s=>s.dialog);
  return dialog?<DialogContent dialog={dialog} key={`${dialog.sessionFile}:${dialog.id}`}/>:null;
}
