import {useEffect,useState,type FormEvent} from "react";
import {send} from "../../store/runtime";
import {notify,useOverlayStore} from "../../store/stores";
import {useStickToBottom} from "../../hooks/useStickToBottom";
import {Icon} from "../common/Icon";

// 终端日志：贴底跟随 + 回到底部按钮（纯图标）
function TerminalOutput({text}:{text:string}){
  const {scroller,inner,isStuck,jump}=useStickToBottom();
  return <div className="tm-body-wrap">
    <div className="tm-body" ref={scroller} tabIndex={0} role="log"><div ref={inner}><pre>{text||"(暂无输出)"}</pre></div></div>
    {!isStuck&&<button className="icon-btn tm-jump" aria-label="回到底部" title="回到底部" onClick={jump}><Icon slot="ui.arrowDown" size={16}/></button>}
  </div>;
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
  const {terminals,terminalId,terminalText}=useOverlayStore();
  const [command,setCommand]=useState("");
  const [info,setInfo]=useState(false);
  const [starting,setStarting]=useState(false);
  const [armed,setArmed]=useState(false);
  const term=terminals.find(item=>item.id===terminalId);
  const page=term?1:0;

  useEffect(()=>{send({type:"terminals"});},[]);
  useEffect(()=>{
    if(!terminalId)return;
    send({type:"terminal-subscribe",id:terminalId});
    return()=>{send({type:"terminal-unsubscribe",id:terminalId});};
  },[terminalId]);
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
    if(terminalId&&send({type:"terminal-input",id:terminalId,data:`${command}\n`}))setCommand("");
  }
  const back=()=>useOverlayStore.setState({terminalId:undefined,terminalText:""});
  const kill=()=>{
    if(!term)return;
    if(!armed){setArmed(true);notify("再次点击结束终端");return;}
    send({type:"terminal-close",id:term.id});
    useOverlayStore.setState({terminalId:undefined,terminalText:""});
  };

  return <div className={`overlay term-overlay${closing?" closing":""}`} id="term-modal" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <section className={`term-panel${closing?" closing":""}`} role="dialog" aria-modal="true" aria-label="后台终端">
      <header className="modal-header">
        {term
          ? <button className="icon-btn" aria-label="返回终端列表" title="返回终端列表" onClick={back}><Icon slot="ui.arrowLeft"/></button>
          : <strong>后台终端</strong>}
        <span className="term-title">{term?.name??"后台终端"}</span>
        <span className="spacer"/>
        {term&&<>
          <button className="icon-btn" aria-pressed={info} aria-label="终端信息" title="终端信息" onClick={()=>setInfo(!info)}><Icon slot="ui.info" size={18}/></button>
          <button className={`icon-btn term-kill${armed?" armed":""}`} aria-label={armed?"再次点击确认结束终端":"结束终端"} title={armed?"再次点击确认结束终端":"结束终端"} onClick={kill}><Icon slot="ui.power" size={18}/></button>
        </>}
        <button className="icon-btn" aria-label="关闭终端面板" title="关闭" onClick={close}><Icon slot="ui.x"/></button>
      </header>

      <div className="term-slide">
        <div className="term-pages" style={{transform:`translateX(${page*50}%)`}}>
          <div className="term-page" aria-hidden={page===1||undefined} inert={page===1||undefined}>
            <div className="tm-list row-list">
              {!terminals.length&&<p className="muted">没有后台终端。</p>}
              {terminals.map(item=><button type="button" className="nav-row" key={item.id} onClick={()=>{setCommand("");useOverlayStore.setState({terminalId:item.id,terminalText:""});}}>
                <i className={`row-dot ${item.commandState==="running"?"live":"idle"}`}/>
                <span>{item.name}</span>
                <small>{item.state==="exited"?`退出 ${item.exitCode??""}`:item.commandState==="running"?"运行中":"空闲"}</small>
                <Icon slot="ui.arrowRight" size={16}/>
              </button>)}
              {starting?<StartForm onDone={()=>setStarting(false)}/>:<button className="ui-btn" onClick={()=>setStarting(true)}>新建后台终端</button>}
            </div>
          </div>
          <div className="term-page" aria-hidden={page===0||undefined} inert={page===0||undefined}>
            {term&&<>
              <div className={`tm-info${info?" open":""}`}><div className="tm-info-inner">
                <span className="muted">{term.state} · {term.commandState}</span>
                <span className="muted">{term.description}</span>
                <code>{term.cwd}</code>
                <code>{term.command}</code>
                <button className="ui-btn" onClick={()=>useOverlayStore.setState({terminalText:""})}>清空当前视图</button>
              </div></div>
              <TerminalOutput text={terminalText}/>
              <form className="tm-input-bar" onSubmit={transmit}>
                <span aria-hidden="true">$</span>
                <input className="ui-input" aria-label="向终端输入指令" value={command} onChange={event=>setCommand(event.target.value)}/>
                <button className="ui-btn danger" type="button" aria-label="发送 Ctrl+C 中断" title="发送 Ctrl+C" onClick={()=>send({type:"terminal-signal",id:term.id,signal:"SIGINT"})}>^C</button>
                <button className="icon-btn" aria-label="发送指令" title="发送" type="submit"><Icon slot="send"/></button>
              </form>
            </>}
          </div>
        </div>
      </div>
    </section>
  </div>;
}