import {useEffect,useRef,useState} from "react";
import type {LoginResult} from "../domain/apps";
import {api} from "../store/runtime";
import {Button,Input} from "../components/common/Controls";
import {FormField} from "../components/common/FormField";

type Started=Extract<LoginResult,{kind:"started"}>;
type Props={target?:{id:string;email:string};close:(message:string)=>void};

function cancel(flow:string){
  return api.cockpitLogin({kind:"cancel",flow}).then(result=>result.kind==="cancelled",()=>false);
}

export function CockpitLogin({target,close}:Props){
  const [session,setSession]=useState<Started>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const active=useRef(true);
  const flow=useRef<string|undefined>(undefined);
  const finishing=useRef(false);
  useEffect(()=>{
    active.current=true;
    return ()=>{
      active.current=false;
      if(flow.current&&!finishing.current)void cancel(flow.current);
    };
  },[]);
  useEffect(()=>{
    if(!session)return;
    const timer=setTimeout(()=>{
      if(!finishing.current)close("登录已超时，请重新发起。");
    },session.expiresIn*1000);
    return ()=>clearTimeout(timer);
  },[session,close]);

  async function start(){
    setBusy(true);
    const result=await api.cockpitLogin({kind:"start",accountId:target?.id}).catch(()=>undefined);
    if(!active.current){
      if(result?.kind==="started")void cancel(result.flow);
      return;
    }
    setBusy(false);
    if(result?.kind!=="started"){setError(result?.kind==="busy"?"已有登录进行中，请稍后重试。":"无法开始登录，请检查主机授权。");return;}
    flow.current=result.flow;
    setSession(result);setError("");
  }

  async function finish(current:Started){
    const callback=input.current?.value.trim()||undefined;
    if(input.current)input.current.value="";
    if(callback&&!/^http:\/\/localhost:\d+\/auth\/callback\?/.test(callback)){
      setError("请粘贴完整的 localhost 回调地址。");return;
    }
    setBusy(true);finishing.current=true;
    const result=await api.cockpitLogin({kind:"finish",flow:current.flow,callback}).catch(()=>undefined);
    if(!active.current)return;
    finishing.current=false;setBusy(false);
    if(result?.kind==="waiting"||result?.kind==="invalid"){
      setError("尚未收到有效回调，请完成登录或粘贴本次回调地址。");return;
    }
    flow.current=undefined;
    if(result?.kind==="expired")return close("登录已超时，请重新发起。");
    if(result?.kind==="mismatch")return close("登录身份不匹配，未保存。请使用原账号和工作区。");
    if(result?.kind!=="saved"||(target&&result.accountId!==target.id))return close("登录结果未确认，请核对账号列表。未自动重试。");
    close(target?"已重新授权，请核对账号状态。":"已保存账号。新账号需手动加入号池。");
  }

  async function leave(){
    if(input.current)input.current.value="";
    const id=flow.current;
    flow.current=undefined;setBusy(true);
    const ok=!id||await cancel(id);
    if(active.current)close(ok?"已取消登录。":"未确认取消，请等待登录超时。");
  }

  return <section className="cockpit">
    <h1>{target?"重新授权":"添加账号"}</h1>
    <div>{target?`请用 ${target.email} 登录并选择原工作区。`:"新账号不会自动加入号池。"}</div>
    {session?<>
      <a  href={session.authUrl} target="_blank" rel="noopener noreferrer">打开 Codex 官方登录页</a>
      <div>登录后返回此页。若手机提示 localhost 无法访问，请复制浏览器地址栏中的完整地址，粘贴到下方。不要发到聊天中。</div>
      <FormField label="回调地址"><Input type="password" ref={input} placeholder="回调地址（可选）" autoComplete="off" spellCheck={false} maxLength={8192} disabled={busy}/></FormField>
      <Button disabled={busy} onClick={()=>void finish(session)}>完成授权</Button>
    </>:<Button disabled={busy} onClick={()=>void start()}>开始官方登录</Button>}
    {error&&<p role="alert">{error}</p>}
    <Button disabled={busy} onClick={()=>void leave()}>取消登录</Button>
  </section>;
}
