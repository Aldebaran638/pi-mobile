import {useCallback,useEffect,useRef,useState} from "react";
import {encodeAttachments,useDragDropFiles} from "../../hooks/useDragDropFiles";
import {send,submitPrompt,refreshSession} from "../../store/runtime";
import {readDraft,setDraft,useAuthStore,useChatStore,useComposerStore,useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {ModelsPopup,PermissionPopup,QueueDock,permissionModes,permissionNames} from "./Popups";
import {Effort,ThinkPicker,clampLevel,thinkLabel} from "./ThinkPicker";
import {ModelMark} from "./ModelPicker";
import {TerminalPanel} from "../overlays/TerminalPanel";
import "./composer.css";

type Popup="files"|"model"|"perm"|"think"|"terminal";
export function Composer({sessionFile}:{sessionFile:string}){
  const [popup,setPopup]=useState<Popup>(), close=useCallback(()=>setPopup(undefined),[]);
  const draft=useComposerStore(s=>s.drafts[sessionFile]);
  const session=useChatStore(s=>s.session),chat=useChatStore(s=>s.chat),plan=useChatStore(s=>s.plan);
  const bangRunning=useChatStore(s=>s.bashRunning),connection=useAuthStore(s=>s.connection),terminals=useOverlayStore(s=>s.terminals);
  const input=useRef<HTMLTextAreaElement>(null),root=useRef<HTMLElement>(null),imagePicker=useRef<HTMLInputElement>(null),filePicker=useRef<HTMLInputElement>(null);
  const busy=bangRunning||chat.streaming||!!session?.streaming||!!session?.compacting;
  const ready=!!draft&&(!!draft.text.trim()||draft.files.length>0);
  const permission=session?.permissionMode??"ask", effort=clampLevel(session?.thinkingLevel??"off",session?.model);
  const available=connection==="online";
  const update=(next:Parameters<typeof setDraft>[1])=>setDraft(sessionFile,next);
  const add=useCallback((files:File[])=>void encodeAttachments(files).then(newFiles=>{
    const old=readDraft(sessionFile);setDraft(sessionFile,{files:[...old.files,...newFiles]});
  }),[sessionFile]);
  const dragging=useDragDropFiles(add);
  useEffect(()=>{
    // Esc：先关弹层；没有弹层就暂停当前回合（点停止按钮的等价物）。
    // 在别的输入框里按 Esc（改标题、弹层里的输入）不算暂停。
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape")return;
      const target=event.target;
      const editing=target instanceof HTMLElement&&target.id!=="chat-input"&&(target.tagName==="INPUT"||target.tagName==="TEXTAREA"||target.isContentEditable);
      if(editing)return;
      if(popup){close();return;}
      const overlay=useOverlayStore.getState();
      if(overlay.dialog||overlay.image)return;
      const live=useChatStore.getState();
      if(!(live.bashRunning||live.chat.streaming||live.session?.streaming||live.session?.compacting))return;
      send({type:live.bashRunning?"bash_abort":"abort"});
    };
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!root.current?.contains(event.target))close();};
    document.addEventListener("keydown",escape);document.addEventListener("pointerdown",outside);
    return()=>{document.removeEventListener("keydown",escape);document.removeEventListener("pointerdown",outside);};
  },[close,popup]);
  // Shift+Tab 轮换权限模式，Alt+P 切计划模式，Alt+R 从会话文件刷新状态。
  // 挂在 document 上：焦点在输入框里也要能按。
  useEffect(()=>{
    const keys=(event:KeyboardEvent)=>{
      if(event.key==="Tab"&&event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
        event.preventDefault();
        const current=useChatStore.getState().session?.permissionMode??"ask";
        const index=permissionModes.indexOf(current);
        send({type:"permission-mode",mode:permissionModes[(index+1)%permissionModes.length]??"ask"});
        return;
      }
      if(event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.key==="p"||event.key==="P")){
        event.preventDefault();send({type:"plan-mode"});return;
      }
      if(event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.key==="r"||event.key==="R")){
        event.preventDefault();refreshSession();
      }
    };
    document.addEventListener("keydown",keys);
    return()=>document.removeEventListener("keydown",keys);
  },[]);
  const toggle=(name:Popup)=>{
    if(popup!==name&&name==="model")send({type:"model-catalog"});
    setPopup(popup===name?undefined:name);
  };
  const sendOrStop=()=>{if(busy)send({type:bangRunning?"bash_abort":"abort"});else submitPrompt(sessionFile);};
  if(!draft)return null;
  return <footer className={`composer mode-${draft.bang}`} ref={root}>
    <div className="composer-inner read-width">
      <QueueDock queue={chat.queue}/>
      {(busy||session?.drift||(session?.contextUsage?.percent??0)>75)&&<div className="composer-adv" id="composer-adv">
        <button className={`adv-btn${session?.drift?" drift":""}`} id="btn-refresh" title="从会话文件刷新状态 (Alt+R)" aria-label="刷新" onClick={refreshSession}><Icon slot="refresh"/></button>
        <button className={`adv-btn${session?.compacting?" busy":""}`} id="btn-compact" title="压缩上下文" aria-label="压缩上下文" onClick={()=>send({type:session?.compacting?"abort":"compact"})}><Icon slot="compact"/></button>
        {chat.streaming&&<><button className="adv-btn" id="btn-steer" aria-label="转向当前回合" title="插入当前回合 (Ctrl+Shift+Enter)" disabled={!ready} onClick={()=>submitPrompt(sessionFile,"steer")}><Icon slot="steer"/></button><button className="adv-btn" id="btn-queue" aria-label="排队为跟进消息" title="排队为跟进消息 (Ctrl+Enter)" disabled={!ready} onClick={()=>submitPrompt(sessionFile,"followUp")}><Icon slot="queue"/></button></>}
      </div>}
      {!!draft.files.length&&<div className="attach-preview">{draft.files.map((file,index)=><div className="attachment" key={`${file.name}-${index}`}>
        {file.isImage?<img src={`data:${file.mime};base64,${file.data}`} alt=""/>:<Icon slot="ui.doc"/>}<span>{file.name}</span><button className="icon-btn" aria-label={`移除 ${file.name}`} onClick={()=>update({files:draft.files.filter((_x,i)=>index!==i)})}><Icon slot="ui.x" size={15}/></button>
      </div>)}</div>}
      <div className="composer-main">
        <div className="ct-cell"><button className="attach-btn" id="btn-attach" aria-label="附加文件" aria-expanded={popup==="files"} onClick={()=>toggle("files")}><Icon slot="ui.attach" size={22}/></button>
          {popup==="files"&&<div className="ct-pop file-chooser"><button className="popover-row" onClick={()=>{imagePicker.current?.click();close();}}><Icon slot="ui.image"/>图片 · 相机 / 相册</button><button className="popover-row" onClick={()=>{filePicker.current?.click();close();}}><Icon slot="ui.doc"/>浏览设备文件</button></div>}
        </div>
        <input ref={imagePicker} type="file" hidden multiple accept="image/*" onChange={event=>{add([...event.target.files??[]]);event.target.value="";}}/>
        <input ref={filePicker} type="file" hidden multiple onChange={event=>{add([...event.target.files??[]]);event.target.value="";}}/>
        <textarea ref={input} id="chat-input" rows={1} aria-label="消息输入" value={draft.text} onChange={event=>update({text:event.target.value})}
          onPaste={event=>{const files=[...event.clipboardData.files];if(files.length){event.preventDefault();add(files);}}}
          onKeyDown={event=>{
            // 光标在最前面时按 ! 直接切指令模式（0→1→2→0），字符本身不插入
            if(event.key==="!"&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&input.current?.selectionStart===0&&input.current.selectionEnd===0){
              event.preventDefault();update({bang:draft.bang===0?1:draft.bang===1?2:0});return;
            }
            if(event.key!=="Enter"||!(event.ctrlKey||event.metaKey)||event.nativeEvent.isComposing)return;
            event.preventDefault();
            if(!available||!ready)return;
            // 生成中：默认排进队列（跟进消息），按住 Shift 改成插入当前回合（转向）
            if(busy)submitPrompt(sessionFile,event.shiftKey?"steer":"followUp");
            else submitPrompt(sessionFile);
          }}/>
        <button id="btn-send" className={`send-btn${busy?" is-stop":ready?" ready":""}`} aria-label={bangRunning?"停止指令":session?.compacting?"取消压缩":busy?"停止生成":"发送"} disabled={!available||!busy&&!ready} onClick={sendOrStop}><Icon slot={busy?"stop":"send"} size={22}/></button>
      </div>
      <div className="composer-tools">
        <button className={`ct-btn bang mode-${draft.bang}`} id="btn-bang" aria-label="切换指令模式" title="指令模式：! 输出喂模型 / !! 只记日志" onClick={()=>{update({bang:draft.bang===0?1:draft.bang===1?2:0});input.current?.focus();}}><Icon slot={`bang.m${draft.bang}`}/></button>
        <button className="ct-btn plan-btn" id="btn-plan" aria-label="计划模式" aria-pressed={plan} title="计划模式 (Alt+P)" onClick={()=>send({type:"plan-mode"})}><Icon slot={plan?"ui.planOn":"ui.planOff"}/></button>
        <button className="ct-btn" id="btn-terminals" aria-label="持久终端" aria-expanded={popup==="terminal"} onClick={()=>toggle("terminal")}><Icon slot="terminal"/>{terminals.length>0&&<small>{terminals.length}</small>}</button>
        <span className="spacer"/>
        <div className="ct-cell"><button className="ct-btn" id="btn-perm" aria-label="权限模式" aria-expanded={popup==="perm"} title="权限模式 (Shift+Tab 轮换)" onClick={()=>toggle("perm")}><span className="perm-ic"><Icon slot={`permModes.${permission}`} className="ic on"/></span><span className="ct-caption">{permissionNames[permission]}</span></button>{popup==="perm"&&<PermissionPopup current={permission} close={close}/>}</div>
        <div className="ct-cell model-cell"><button className="ct-btn" id="btn-model" aria-label="模型" aria-expanded={popup==="model"} onClick={()=>toggle("model")}><ModelMark model={session?.model}/><span className="ct-caption" id="model-btn-label">{session?.model?.name??"模型"}</span></button>{popup==="model"&&<ModelsPopup/>}</div>
        <div className="ct-cell"><button className="ct-btn" id="btn-think" aria-label="思考强度" aria-expanded={popup==="think"} onClick={()=>toggle("think")}><Effort level={effort}/><span className="ct-caption">{thinkLabel(effort)}</span></button>{popup==="think"&&<ThinkPicker level={effort} model={session?.model} close={close}/>}</div>
      </div>
    </div>
    {dragging&&<div className="drop-veil" role="status"><Icon slot="ui.attach"/>松开以添加文件</div>}
    {popup==="terminal"&&<TerminalPanel close={close}/>}
  </footer>;
}
