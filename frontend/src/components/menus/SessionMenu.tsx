import {useEffect,useState} from "react";
import {completed} from "../../domain/taskBoard";
import {closeSession,navigate,newSession,refreshSession,send} from "../../store/runtime";
import {useChatStore,useOverlayStore} from "../../store/stores";
import {useTheme} from "../../theme/themeEngine";
import {Icon, type IconSlot} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {Popover} from "../overlays/Popover";
import {ThemeGrid} from "../menus/ThemeGrid";

export function SessionMenu({close,rename,tasks,inbox,prompts,requests,skills}:{close:()=>void;rename?:()=>void;tasks?:()=>void;inbox?:()=>void;prompts?:()=>void;requests?:()=>void;skills?:()=>void}){return SessionMenuBody({close,rename,tasks,inbox,prompts,requests,skills});}
function SessionMenuBody({close,rename,tasks,inbox,prompts,requests,skills}:{close:()=>void;rename?:()=>void;tasks?:()=>void;inbox?:()=>void;prompts?:()=>void;requests?:()=>void;skills?:()=>void}){
  const session=useChatStore(s=>s.session),plan=useChatStore(s=>s.plan),pendingExec=useChatStore(s=>s.pendingExecution);
  const board=useChatStore(s=>s.board);
  const rows=board?.project.filter(row=>!row.parent);
  const questions=useOverlayStore(s=>s.questions.length);
  const theme=useTheme(s=>s.active.name);
  const [themes,setThemes]=useState(false);
  // Esc 逐层退：主题页先退，其余交给 Popover 关闭（capture 阶段抢在 Popover 之前）。
  useEffect(()=>{
    if(!themes)return;
    const onKey=(event:KeyboardEvent)=>{
      if(event.key!=="Escape")return;
      event.preventDefault();
      setThemes(false);
    };
    document.addEventListener("keydown",onKey,{capture:true});
    return()=>document.removeEventListener("keydown",onKey,{capture:true});
  },[themes]);
  function row(slot:IconSlot,label:string,action:()=>void,hint?:string,tone=""){
    return <button className={`menu-line ${tone}`} onClick={()=>{close();action();}}>
      <Icon slot={slot} size={18}/><span>{label}</span>{hint&&<small>{hint}</small>}
    </button>;
  }
  const title=themes?"外观与主题":session?"会话选项":"主题与设置";
  return <Popover open onClose={close} id="menu-pop" className="session-menu" label={title}>
    <header className="modal-header">
      {themes&&<IconButton aria-label="返回菜单" onClick={()=>setThemes(false)}><Icon slot="ui.arrowLeft"/></IconButton>}
      <strong>{title}</strong><span className="spacer"/><IconButton aria-label="关闭菜单" onClick={close}><Icon slot="ui.x"/></IconButton>
    </header>
    {themes?<ThemeGrid/>:<>
      {session&&<>
        <div className="menu-group">
          {inbox&&row("ui.chat","会话待办",inbox,questions?`${questions} 待回答`:undefined,questions?"highlight":"")}
          {prompts&&row("ui.doc","来源总览",prompts)}
          {session.sessionFile&&row("ui.folder","这个会话的 Skill",()=>navigate({screen:"session-skills",sessionFile:session.sessionFile!}))}
          {skills&&row("ui.folder","Skill 管理",skills)}
          {requests&&row("ui.process","请求检查",requests)}
          {session.sessionFile&&session.cwd&&row("ui.idea","灵感",()=>navigate({screen:"ideas",sessionFile:session.sessionFile!,cwd:session.cwd!}))}
          {tasks&&row("ui.checklist","任务清单",tasks,rows?.length?`${completed(rows)} / ${rows.length}`:undefined,"highlight")}
          {row(plan?"ui.planOn":"ui.planOff",plan?"关闭计划模式":"计划模式（只读）",()=>send({type:"plan-mode"}),plan?"已开启":"已关闭")}
          {plan&&row("ui.doc","审阅计划",()=>send({type:"plan-review"}))}
          {pendingExec&&!plan&&row("ui.doc","执行已批准任务",()=>send({type:"plan-review"}))}
        </div>
        <div className="menu-group">
          {rename&&row("ui.themeEdit","重命名会话",rename)}
          {row("ui.plus","新会话（同目录）",()=>{if(session.cwd)newSession(session.cwd);})}
          {row("refresh","刷新会话",refreshSession)}
          {row("compact","压缩上下文",()=>send({type:"compact"}))}
        </div>
      </>}
      <div className="menu-group">
        <button className="menu-line" onClick={()=>setThemes(true)}><Icon slot="ui.sun" size={18}/><span>外观与主题</span><small>{theme}</small><Icon slot="ui.arrowRight" size={14}/></button>
        {row("ui.folder","Skill 管理",()=>navigate({screen:"skills"}))}
        {row("ui.ports","设置与快捷键",()=>navigate({screen:"settings"}))}
      </div>
      {session&&<div className="menu-group">{row("ui.power","关闭会话",closeSession,undefined,"error")}</div>}
    </>}
  </Popover>;
}
