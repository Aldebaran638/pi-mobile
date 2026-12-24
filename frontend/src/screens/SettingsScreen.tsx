import {useEffect,useRef,useState} from "react";
import {bindingFromEvent,conflicting,defaultBindings,shortcutMeta,type Bindings,type ShortcutId} from "../domain/shortcuts";
import {navigate} from "../store/runtime";
import {requestBindings,resetAllBindings,setBinding,useShortcutsStore} from "../store/shortcuts";
import {Icon} from "../components/common/Icon";
import {IconButton} from "../components/common/IconButton";
import {PageStage} from "../components/layout/PageStage";
import "./settings.css";
import {Button} from "../components/common/Controls";
import {PageInfo} from "../components/common/PageInfo";

// 快捷键录制：按下组合键即回写 shortcuts.json；Esc 取消，单独按修饰键不算。
// 和别的动作撞了就不收，提示是谁占着。
function useRecorder(bindings:Bindings,write:(id:ShortcutId,value:string)=>void){
  const [recording,setRecording]=useState<ShortcutId>();
  const [problem,setProblem]=useState<string>();
  const live=useRef({bindings,write});
  live.current={bindings,write};
  useEffect(()=>{
    if(!recording)return;
    const onKey=(event:KeyboardEvent)=>{
      event.preventDefault();
      event.stopPropagation();
      if(event.key==="Escape"&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&!event.metaKey){setRecording(undefined);setProblem(undefined);return;}
      const value=bindingFromEvent(event);
      if(!value)return;
      const owner=shortcutMeta.find(item=>item.id!==recording&&live.current.bindings[item.id]===value);
      if(owner){setProblem(`${value} 已被「${owner.name}」占用`);return;}
      live.current.write(recording,value);
      setProblem(undefined);
      setRecording(undefined);
    };
    document.addEventListener("keydown",onKey,true);
    return()=>document.removeEventListener("keydown",onKey,true);
  },[recording]);
  return {recording,problem,start:(id:ShortcutId)=>{setProblem(undefined);setRecording(id);},cancel:()=>{setRecording(undefined);setProblem(undefined);}};
}

export function SettingsScreen(){
  const bindings=useShortcutsStore(s=>s.bindings);
  const recorder=useRecorder(bindings,setBinding);
  const dupes=conflicting(bindings);
  // 进来先问服务端要一次：直接打开 #/settings 时还没收过广播
  useEffect(()=>{requestBindings();},[]);
  return <PageStage className="settings-page">
    <section className="settings-section">
      <header className="settings-head">
        <h2>快捷键</h2>
        <PageInfo label="页面说明" title="快捷键">
          <p>点「录制」后按下想要的组合键。修饰键用 Ctrl / Alt / Shift，Esc 取消录制。Mac 上按 ⌘ 等同于 Ctrl。</p>
          <p>绑定写在项目的 <code>shortcuts.json</code> 里，多设备共用同一份。</p>
          <p>灰色的 ↻ 表示这一项已经是默认值；改过之后才能恢复。</p>
        </PageInfo>
        <Button onClick={()=>{resetAllBindings();recorder.cancel();}}>恢复默认</Button>
      </header>
      {dupes.length>0&&<p className="settings-warn" role="status">{dupes.join("、")} 被多个动作占用，后触发的会盖住前一个。</p>}
      {recorder.problem&&<p className="settings-warn" role="status">{recorder.problem}</p>}
      <ul className="shortcut-list">
        {shortcutMeta.map(entry=>{
          const value=bindings[entry.id];
          const custom=value!==defaultBindings[entry.id];
          const active=recorder.recording===entry.id;
          return <li key={entry.id} className={`shortcut-row${active?" recording":""}`} data-shortcut={entry.id}>
            <div className="shortcut-copy">
              <strong>{entry.name}</strong>
              <small>{entry.hint}</small>
            </div>
            <kbd className="shortcut-key" aria-label={`${entry.name} 的当前快捷键`}>{active?"按下组合键…":value}</kbd>
            <Button className="ui-btn shortcut-record" onClick={()=>active?recorder.cancel():recorder.start(entry.id)}>{active?"取消":"录制"}</Button>
            {/* 已经是默认值时按钮不可点，但要说清为什么 —— 一排灰按钮看着像坏了 */}
            <IconButton className="shortcut-reset" aria-label={custom?`恢复 ${entry.name} 的默认快捷键`:`${entry.name} 已经是默认快捷键`} title={custom?`恢复默认（${defaultBindings[entry.id]}）`:`已经是默认值（${defaultBindings[entry.id]}）`} disabled={!custom} onClick={()=>{
              setBinding(entry.id,defaultBindings[entry.id]);recorder.cancel();
            }}><Icon slot="refresh" size={16}/></IconButton>
          </li>;
        })}
      </ul>
      <p className="settings-note">输入框最前面按 <kbd>!</kbd> 切换指令模式 0/1/2；<kbd>Enter</kbd> 换行。</p>
    </section>
    <section className="settings-section">
      <header className="settings-head">
        <h2>外观</h2>
        <PageInfo label="页面说明" title="外观"><p>主题在聊天页右上角「⋯」里切换，主题插件可覆写颜色、图标、动效与滚动条。</p></PageInfo>
      </header>
      <Button onClick={()=>navigate({screen:"home"})}>返回主页</Button>
    </section>
  </PageStage>;
}