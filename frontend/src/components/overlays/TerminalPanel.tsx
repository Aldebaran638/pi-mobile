import {useEffect,useState,type FormEvent} from "react";
import {send} from "../../store/runtime";
import {useOverlayStore} from "../../store/stores";
import {useStickToBottom} from "../../hooks/useStickToBottom";
import {Icon} from "../common/Icon";

function TerminalOutput({text}:{text:string}){
  const {scroller,inner,isStuck,jump}=useStickToBottom();
  return <div className="tm-body-wrap"><div className="tm-body" ref={scroller} tabIndex={0} role="log"><div ref={inner}><pre>{text||"(暂无输出)"}</pre></div></div>{!isStuck&&<button className="ui-btn tm-jump" onClick={jump}>回到底部</button>}</div>;
}
export function TerminalPanel({close}:{close:()=>void}){
  const {terminals,terminalId,terminalText}=useOverlayStore();
  const [command,setCommand]=useState(""),[info,setInfo]=useState(false),[starting,setStarting]=useState(false);
  const term=terminals.find(item=>item.id===terminalId);
  useEffect(()=>{
    send({type:"terminals"});
    return()=>{useOverlayStore.setState({terminalId:undefined,terminalText:""});};
  },[]);
  useEffect(()=>{
    if(!terminalId)return;
    send({type:"terminal-subscribe",id:terminalId});
    return()=>{send({type:"terminal-unsubscribe",id:terminalId});};
  },[terminalId]);
  function transmit(event:FormEvent){event.preventDefault();if(terminalId&&send({type:"terminal-input",id:terminalId,data:`${command}\n`}))setCommand("");}
  return <div className="overlay term-overlay" id="term-modal" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <section className="term-panel" role="dialog" aria-modal="true" aria-label="后台终端">
      <header className="modal-header">
        {term&&<button className="icon-btn" aria-label="返回终端列表" onClick={()=>useOverlayStore.setState({terminalId:undefined,terminalText:""})}><Icon slot="ui.arrowLeft"/></button>}
        <strong>{term?.name??"后台终端"}</strong><span className="spacer"/>
        {term&&<><button className="ui-btn" aria-expanded={info} onClick={()=>setInfo(!info)}>信息</button><button className="ui-btn danger" onClick={()=>{if(confirm(`关闭 ${term.name}？`)){send({type:"terminal-close",id:term.id});useOverlayStore.setState({terminalId:undefined,terminalText:""});}}}>结束终端</button></>}
        <button className="icon-btn" aria-label="关闭终端弹窗" onClick={close}><Icon slot="ui.x"/></button>
      </header>
      {term?<>
        {info&&<div className="tm-info muted"><span>{term.state} · {term.commandState}</span><span>{term.description}</span><code>{term.cwd}</code><code>{term.command}</code><button className="ui-btn" onClick={()=>useOverlayStore.setState({terminalText:""})}>清空当前视图</button></div>}
        <TerminalOutput text={terminalText}/>
        <form className="tm-input-bar" onSubmit={transmit}><span aria-hidden="true">$</span><input className="ui-input" aria-label="向终端输入指令" value={command} onChange={event=>setCommand(event.target.value)}/><button className="ui-btn danger" type="button" aria-label="发送 Ctrl+C 中断" onClick={()=>send({type:"terminal-signal",id:term.id,signal:"SIGINT"})}>^C</button><button className="icon-btn" aria-label="发送指令" type="submit"><Icon slot="send"/></button></form>
      </>:<div className="tm-list row-list">
        {!terminals.length&&<p className="muted">没有后台终端。</p>}
        {terminals.map(item=><button type="button" className="nav-row" key={item.id} onClick={()=>{setInfo(false);setCommand("");useOverlayStore.setState({terminalId:item.id,terminalText:""});}}><i className={`row-dot ${item.commandState==="running"?"live":"idle"}`}/><span>{item.name}</span><small>{item.state==="exited"?`退出 ${item.exitCode??""}`:item.commandState==="running"?"运行中":"空闲"}</small><Icon slot="ui.arrowRight" size={16}/></button>)}
        {starting?<form className="term-start" onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);if(send({type:"terminal-start",name:String(data.get("name")??""),description:String(data.get("description")??""),command:String(data.get("command")??"")}))setStarting(false);}}><input aria-label="名称" name="name" className="ui-input" required/><input aria-label="说明" name="description" className="ui-input" required/><input aria-label="启动命令" name="command" className="ui-input" required/><button className="ui-btn primary" type="submit">启动</button></form>:<button className="ui-btn" onClick={()=>setStarting(true)}>新建后台终端</button>}
      </div>}
    </section>
  </div>;
}
