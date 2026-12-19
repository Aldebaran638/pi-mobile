import {useEffect,useMemo,useState,type FormEvent} from "react";
import {parseAnsi} from "../../domain/ansi";
import {send} from "../../store/runtime";
import {useAuthStore,notify,useOverlayStore} from "../../store/stores";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {createPortal} from "react-dom";
import {useStickToBottom} from "../../hooks/useStickToBottom";
import {Icon} from "../common/Icon";
import type {Terminal} from "../../domain/protocol";

function TerminalAge({start}:{start:number}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[]);
  const seconds=Math.max(0,Math.floor((now-start)/1000));
  return <small>已打开 {Math.floor(seconds/3600)}:{String(Math.floor(seconds/60)%60).padStart(2,"0")}:{String(seconds%60).padStart(2,"0")}</small>;
}

function status(term:Terminal){
  if(term.state==="closing")return "正在关闭";
  if(term.state==="exited")return `已退出 · ${term.exitCode??"结果未知"}`;
  if(term.commandState==="finished")return `命令结束 · 退出码 ${term.exitCode??"未知"}`;
  return term.commandState==="running"?"运行中":"空闲";
}

// 终端只留 262144 字符；解析只扫尾部 20 万，避免长日志每帧重扫整段。
const PARSE_LIMIT=200000;

// 终端日志：贴底跟随 + 回到底部按钮（纯图标）
function TerminalOutput({text,empty}:{text:string;empty:string}){
  const {scroller,inner,isStuck,jump}=useStickToBottom();
  const runs=useMemo(()=>parseAnsi(text.length>PARSE_LIMIT?text.slice(-PARSE_LIMIT):text),[text]);
  return <div className="tm-body-wrap">
    <div className="tm-body" ref={scroller} tabIndex={0} role="log"><div ref={inner}>{text?<pre>{runs.map((run,index)=><span key={index} className={runClass(run)}>{run.text}</span>)}</pre>:<p className="tm-empty-state">{empty}</p>}</div></div>
    {!isStuck&&<button className="icon-btn tm-jump" aria-label="回到底部" title="回到底部" onClick={jump}><Icon slot="ui.arrowDown" size={16}/></button>}
  </div>;
}

function runClass(run:{fg?:number;bg?:number;bold?:boolean;dim?:boolean;italic?:boolean;underline?:boolean}){
  const classes:string[]=[];
  if(run.fg!==undefined)classes.push(`a-f${run.fg}`);
  if(run.bg!==undefined)classes.push(`a-b${run.bg}`);
  if(run.bold)classes.push("a-b");
  if(run.dim)classes.push("a-d");
  if(run.italic)classes.push("a-i");
  if(run.underline)classes.push("a-u");
  return classes.join(" ")||undefined;
}

function StartForm({onDone}:{onDone:()=>void}){
  return <form className="term-start" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    if(send({type:"terminal-start",name:String(data.get("name")??""),description:String(data.get("description")??""),command:String(data.get("command")??"")}))onDone();
  }}>
    <input aria-label="名称" name="name" className="ui-input" placeholder="名称" required/>
    <input aria-label="说明" name="description" className="ui-input" placeholder="说明" required/>
    <input aria-label="启动命令" name="command" className="ui-input" placeholder="启动命令" required/>
    <button className="ui-btn primary" type="submit">启动</button>
  </form>;
}

// 双页滑轨：左页列表、右页详情。返回只滑回左页，不卸载弹窗。
export function TerminalPanel({close,closing}:{close:()=>void;closing?:boolean}){
  const {terminals,terminalId,terminalText,termNotice}=useOverlayStore();
  const online=useAuthStore(s=>s.connection==="online");
  const height=useVisualViewport();
  const [command,setCommand]=useState("");
  const [info,setInfo]=useState(false);
  const [starting,setStarting]=useState(false);
  const [armed,setArmed]=useState(false);
  const term=terminals.find(item=>item.id===terminalId);
  const page=term?1:0;
  const connected=online&&termNotice===terminalId;
  const disabled=!connected||term?.state==="exited"||term?.state==="closing";

  useEffect(()=>{send({type:"terminals"});},[]);
  useEffect(()=>{
    if(!terminalId||!page)return;
    useOverlayStore.setState({termNotice:undefined});
    send({type:"terminal-subscribe",id:terminalId});
    return()=>{send({type:"terminal-unsubscribe",id:terminalId});};
  },[terminalId,page]);
  // 进详情先收起信息面板；离开详情时撤销"待确认"状态
  useEffect(()=>{setInfo(false);setArmed(false);},[terminalId]);
  // 二次点击确认：3 秒没再点就自动解除 arm
  useEffect(()=>{
    if(!armed)return;
    const timer=setTimeout(()=>setArmed(false),3000);
    return()=>clearTimeout(timer);
  },[armed]);

  function transmit(event:FormEvent){
    event.preventDefault();
    if(!disabled&&terminalId&&send({type:"terminal-input",id:terminalId,data:`${command}\n`}))setCommand("");
  }
  const back=()=>useOverlayStore.setState({terminalId:undefined,terminalText:""});
  const kill=()=>{
    if(!term)return;
    if(!armed){setArmed(true);notify("再次点击结束终端");return;}
    send({type:"terminal-close",id:term.id});
    useOverlayStore.setState({terminalId:undefined,terminalText:""});
  };

  return createPortal(<div className={`overlay term-overlay${closing?" closing":""}`} id="term-modal" style={{height}} onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <section className={`term-panel${closing?" closing":""}`} role="dialog" aria-modal="true" aria-label="后台终端">
      <header className="modal-header">
        {term
          ? <button className="icon-btn" aria-label="返回终端列表" title="返回终端列表" onClick={back}><Icon slot="ui.arrowLeft"/></button>
          : null}
        <span className="term-title">{term?.name??"后台终端"}</span>
        <span className="spacer"/>
        {term&&<>
          <button className="icon-btn" aria-pressed={info} aria-label="终端信息" title="终端信息" onClick={()=>setInfo(!info)}><Icon slot="ui.info" size={18}/></button>
          <button className={`icon-btn term-kill${armed?" armed":""}`} aria-label={armed?"再次点击确认结束终端":"结束终端"} title={armed?"再次点击确认结束终端":"结束终端"} onClick={kill}><Icon slot="ui.power" size={18}/></button>
        </>}
        <button className="icon-btn" aria-label="关闭终端面板" title="关闭" onClick={close}><Icon slot="ui.x"/></button>
      </header>

      <div className="term-slide">
        <div className="term-pages" style={{transform:`translateX(${page*-50}%)`}}>
          <div className="term-page" aria-hidden={page===1||undefined} inert={page===1||undefined}>
            <div className="tm-list row-list">
              {!online?<p role="status">连接中断，等待重新连接</p>:terminalId&&!term?<p role="status">正在重新连接终端…</p>:!terminals.length&&<p className="muted">没有后台终端。</p>}
              {terminals.map(item=><button type="button" className="nav-row" key={item.id} onClick={()=>{setCommand("");useOverlayStore.setState({terminalId:item.id,terminalText:""});}}>
                <i className={`row-dot ${item.commandState==="running"?"live":"idle"}`}/>
                <span>{item.name}</span>
                <small>{status(item)}</small>
                <Icon slot="ui.arrowRight" size={16}/>
              </button>)}
              {starting?<StartForm onDone={()=>setStarting(false)}/>:<button className="ui-btn" onClick={()=>setStarting(true)}>新建后台终端</button>}
            </div>
          </div>
          <div className="term-page" aria-hidden={page===0||undefined} inert={page===0||undefined}>
            {term&&<>
              <div className="tm-summary">
                <div><strong>{!online?"连接中断":connected?status(term):"连接中…"}</strong>{term.state!=="exited"&&<TerminalAge start={term.startedAt}/>}</div>
                <span title={term.description}>{term.description}</span>
              </div>
              <div className={`tm-info${info?" open":""}`} inert={!info}><div className="tm-info-inner">
                <span className="muted">{term.state} · {term.commandState}</span>
                <span className="muted">{term.description}</span>
                <code>{term.cwd}</code>
                <code>{term.command}</code>
                <button className="ui-btn" onClick={()=>useOverlayStore.setState({terminalText:""})}>清空当前视图</button>
              </div></div>
              <TerminalOutput text={terminalText} empty={!online?"连接中断":!connected?"等待终端响应…":term.commandState==="running"?"命令运行中，暂时没有输出":"暂无输出"}/>
              <form className="tm-input-bar" onSubmit={transmit}>
                <span aria-hidden="true">$</span>
                <input disabled={disabled} className="ui-input" aria-label="向终端输入指令" value={command} onChange={event=>setCommand(event.target.value)}/>
                <button disabled={disabled} className="ui-btn danger" type="button" aria-label="发送 Ctrl+C 中断" title="发送 Ctrl+C" onClick={()=>send({type:"terminal-signal",id:term.id,signal:"SIGINT"})}>^C</button>
                <button disabled={disabled} className="icon-btn" aria-label="发送指令" title="发送" type="submit"><Icon slot="send"/></button>
              </form>
            </>}
          </div>
        </div>
      </div>
    </section>
  </div>,document.body);
}