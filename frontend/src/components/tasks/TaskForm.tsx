// 新增、改名、拆分、删除共用同一个表单：标题说明动作，正文只有一个输入框，取消与保存固定在底部。
import {useState} from "react";
import type {Task,TaskChange} from "../../domain/taskBoard";
import {TextArea} from "../common/TextArea";

export type Draft={revision:string;text:string} & (
  | {kind:"add";group?:string;parent?:string}
  | {kind:"rename"|"split"|"delete";item:Task}
);

export function TaskForm({draft,stale,waiting,save,cancel}:{draft:Draft;stale:boolean;waiting:boolean;save:(change:TaskChange)=>void;cancel:()=>void}){
  const [text,setText]=useState(draft.text);
  const parts=text.split("\n").map(line=>line.trim()).filter(Boolean);
  const valid=draft.kind==="split"?parts.length>=2&&parts.length<=12&&parts.every(part=>part.length<=512):!!text.trim();
  const heading={add:"新建任务",rename:"修改任务",split:"拆分为子任务",delete:"删除任务"}[draft.kind];
  function submit(){
    switch(draft.kind){
      case "add":save({kind:"add",text:text.trim(),group:draft.group,parent:draft.parent});break;
      case "rename":save({kind:"rename",id:draft.item.id,text:text.trim()});break;
      case "split":save({kind:"split",id:draft.item.id,parts});break;
      case "delete":save({kind:"delete",id:draft.item.id});break;
    }
  }
  return <form className="task-form" onSubmit={event=>{event.preventDefault();if(valid&&!waiting&&!stale)submit();}}>
    <strong>{heading} {draft.kind!=="add"&&draft.item.id}</strong>
    {draft.kind==="delete"?<div className="task-confirm">确认删除「{draft.item.text}」？</div>:<>
      {draft.kind==="split"&&<small>保留原任务。每行一个子任务，输入 2–12 行。</small>}
      <TextArea autoFocus aria-label={heading} value={text} maxLength={draft.kind==="split"?6155:512}
        rows={draft.kind==="split"?4:3} onChange={event=>setText(event.target.value)}/>
    </>}
    {stale&&<small role="alert">清单已变化，未覆盖新内容。请复制草稿，取消后重新编辑。</small>}
    <div className="menu-actions"><button className="ui-btn" type="button" onClick={cancel} disabled={waiting}>取消</button>
      <button className={`ui-btn ${draft.kind==="delete"?"danger":"primary"}`} disabled={!valid||waiting||stale}>{draft.kind==="delete"?"确认删除":"保存"}</button></div>
  </form>;
}