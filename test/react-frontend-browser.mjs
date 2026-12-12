// Requires a real Chromium and puppeteer-core. No production ports, sessions or model credentials.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import puppeteer from "puppeteer-core";

const chrome=process.env.CHROME_BIN;
if(!chrome)throw new Error("Set CHROME_BIN to a real Chromium executable");
const origin="http://127.0.0.1:4790";
const reservation=net.createServer();
await new Promise((resolve,reject)=>reservation.once("error",reject).listen(4790,"127.0.0.1",resolve));
await new Promise(resolve=>reservation.close(resolve));
const tmp=await mkdtemp(path.join(os.tmpdir(),"pi-react-browser-"));
const agent=path.join(tmp,"agent"),home=path.join(tmp,"home"),cwd=path.join(tmp,"workspace");
const token="isolated-react-fixture";
const provider=http.createServer(async (req,res)=>{
  let raw="";for await(const chunk of req)raw+=String(chunk);
  if(req.method!=="POST"||!req.url?.endsWith("/chat/completions")){res.writeHead(404).end();return;}
  const base={id:"fixture-chunk",object:"chat.completion.chunk",created:1700000000,model:"fixture-model"};
  const write=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({...base,choices:[{index:0,delta,finish_reason}]})}\n\n`);
  res.writeHead(200,{"Content-Type":"text/event-stream"});
  const messages=JSON.parse(raw).messages;
  const last=messages.at(-1);
  if(last?.role==="tool"){
    write({role:"assistant",content:"工具调用已完成"});write({},"stop");res.end("data: [DONE]\n\n");return;
  }
  if(last?.role==="user"&&JSON.stringify(last.content).includes("react-tool-read")){
    write({role:"assistant",tool_calls:[{index:0,id:"react_read",type:"function",function:{name:"read",arguments:JSON.stringify({path:"fixture.txt"})}}]});
    write({},"tool_calls");res.end("data: [DONE]\n\n");return;
  }
  write({role:"assistant",content:"## React 流式验收\n\n"});
  for(let i=0;i<55&&!res.destroyed;i++){
    await wait(24);write({content:`段落 ${i+1}：真实 SDK 流式传输，验证浏览器贴底和恢复一致。\n\n`});
  }
  if(!res.destroyed){write({},"stop");res.end("data: [DONE]\n\n");}
});
let backend,browser;
try{
  await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
  await Promise.all([mkdir(agent),mkdir(path.join(home,".pi-mobile"),{recursive:true}),mkdir(cwd)]);
  await writeFile(path.join(home,".pi-mobile/token"),token);
  await writeFile(path.join(cwd,"fixture.txt"),"isolated-read-ok\n");
  await writeFile(path.join(agent,"models.json"),JSON.stringify({providers:{fixture:{baseUrl:`http://127.0.0.1:${provider.address().port}/v1`,apiKey:"fixture",api:"openai-completions",models:[{id:"fixture-model",name:"Fixture Model",reasoning:false,input:["text"],contextWindow:65536,maxTokens:4096}]}}}));
  await writeFile(path.join(agent,"settings.json"),JSON.stringify({defaultProvider:"fixture",defaultModel:"fixture-model"}));
  backend=spawn("bash",["run.sh"],{detached:true,cwd:path.resolve(import.meta.dirname,".."),env:{...process.env,HOME:home,DEV:"0",PI_CODING_AGENT_DIR:agent,PI_MOBILE_NO_AUTH:"0",PI_MOBILE_WEB:"react",PI_MOBILE_HOST:"127.0.0.1",PI_MOBILE_PORT:"4790"},stdio:["ignore","pipe","pipe"]});
  let logs="";backend.stdout.on("data",d=>logs=(logs+d).slice(-10000));backend.stderr.on("data",d=>logs=(logs+d).slice(-10000));
  const query=pathname=>fetch(origin+pathname,{headers:{Authorization:`Bearer ${token}`}});
  let ready=false;
  for(let i=0;i<50;i++){
    if(await query("/api/state").then(r=>r.ok,()=>false)){ready=true;break;}if(backend.exitCode!==null)break;await wait(160);
  }
  assert.ok(ready,logs);
  assert.equal((await fetch(origin+"/api/state")).status,401);
  const snap=await (await query("/api/android-shell")).json();
  for(const filename of ["/index.html","/app.js","/styles.css","/themes/tno-neural-1962.js"])assert.ok(snap.files[filename],filename);
  assert.ok(Object.keys(snap.files).filter(name=>name.startsWith("/assets/")).length>=2);
  assert.ok(Buffer.byteLength(JSON.stringify(snap))<6*1024*1024);
  const pack=await fetch(origin+"/api/theme-pack",{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:'{"mode":"new"}'});
  assert.equal(pack.status,200);const {ticket}=await pack.json();
  assert.equal((await query(`/api/theme-pack?ticket=${ticket}`)).headers.get("content-type"),"application/zip");
  assert.equal((await query("/api/theme-pack?ticket=invalid")).status,404);
  browser=await puppeteer.launch({executablePath:chrome,args:["--no-sandbox"]});
  const desktop=await browser.newPage();
  const errors=[];desktop.on("pageerror",error=>errors.push(error.message));
  await desktop.setViewport({width:1440,height:900});
  await desktop.emulateMediaFeatures([{name:"prefers-color-scheme",value:"dark"}]);
  await desktop.goto(`${origin}/?token=${token}#/sessions?cwd=${encodeURIComponent(cwd)}`);
  await desktop.waitForFunction(()=>document.querySelector("#screen-sessions .primary:not(:disabled)"));
  assert.equal(new URL(desktop.url()).searchParams.has("token"),false);
  await desktop.click("#screen-sessions .primary");
  await desktop.waitForSelector("#chat-input");
  const a=desktop.url();
  await desktop.type("#chat-input","验证真实 SDK 流式请求");
  await desktop.click("#btn-send");
  await desktop.waitForFunction(()=>(() => { const el=document.querySelector("#chat-messages");return el?.textContent.includes("段落 26")&&el.scrollHeight-el.clientHeight>200; })(),{timeout:20000});
  const gap=()=>desktop.$eval("#chat-messages",el=>Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop));
  assert.ok(await gap()<=3,"pinned while content grows");
  await desktop.evaluate(()=>{
    const el=document.getElementById("chat-messages"), log=[];
    window.__scrollProbe=log;
    const note=event=>log.push([event.type,event.target?.tagName,el.scrollTop,el.scrollHeight,el.clientHeight,document.getElementById("btn-jump")?.hidden,event.deltaY]);
    document.addEventListener("wheel",note,{capture:true,passive:true});el?.addEventListener("scroll",note,{passive:true});
  });
  await desktop.mouse.move(850,390);await desktop.mouse.wheel({deltaY:-520});
  await desktop.waitForFunction(()=>{const el=document.getElementById("chat-messages");return !!el&&!document.getElementById("btn-jump")?.hidden&&el.scrollHeight-el.clientHeight-el.scrollTop>48;},{timeout:5000}).catch(async error=>{console.error(await desktop.evaluate(()=>({events:window.__scrollProbe,hit:document.elementFromPoint(850,390)?.outerHTML.slice(0,160),position:document.getElementById("chat-messages")?.scrollTop,button:document.getElementById("btn-jump")?.hidden})));throw error;});
  assert.ok(await gap()>48,"wheel away detaches");
  await desktop.click("#btn-jump");
  await desktop.waitForFunction(()=>document.querySelector("#chat-messages")?.textContent.includes("段落 40")&&document.getElementById("btn-send")?.getAttribute("aria-label")==="发送");
  assert.ok(await gap()<=3,"manual reattach");
  const transcript=()=>desktop.$$eval(".assistant-bubble .md",elements=>elements.map(element=>element.innerText));
  const live=await transcript();assert.equal(live.length,1);
  await desktop.type("#chat-input","draft A");
  await desktop.click("#chat-menu");
  await desktop.waitForSelector('button.theme-choice[title="TNO · 神经核控 1962"]');
  assert.ok(await desktop.$$eval("#menu-themes .theme-tile",items=>items.length)>=6,"both direct and queued theme plugins loaded");
  await desktop.click('button.theme-choice[title="TNO · 神经核控 1962"]');
  await desktop.waitForFunction(()=>document.documentElement.dataset.themePlugin==="tno-neural-1962");
  await desktop.click('button[aria-label="关闭菜单"]');
  // 层叠回归：.composer 带 backdrop-filter，本身就是层叠上下文，.ct-pop 的 z-index 只在其内部有效。
  // 谁给 .messages 正 z-index，输入区弹层就会被聊天内容盖住（模型列表点不到），所以这里两头都钉住。
  await desktop.click("#btn-model");
  await desktop.waitForSelector("#model-pop");
  const stack=await desktop.evaluate(()=>{
    const pop=document.querySelector("#model-pop");
    const bounds=pop.getBoundingClientRect();
    // 只断言"应当能点"的行：所在分组已展开，且中心落在弹层可见区内（列表本身可滚动）
    const rows=[...pop.querySelectorAll(".model-row,.popover-row")].filter(row=>{
      const group=row.closest("details"),box=row.getBoundingClientRect();
      const x=box.left+box.width/2,y=box.top+box.height/2;
      return box.height>0&&(!group||group.open)
        &&x>=bounds.left&&x<=bounds.right&&y>=Math.max(bounds.top,0)&&y<=Math.min(bounds.bottom,innerHeight);
    });
    const blocked=rows.filter(row=>{
      const box=row.getBoundingClientRect();
      const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
      return !(hit&&row.contains(hit));
    });
    const slot=document.querySelector(".theme-backdrop");
    const box=slot.getBoundingClientRect();
    const above=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)?.closest("#chat-messages")?"messages":"backdrop";
    return {rows:rows.length,blocked:blocked.map(row=>row.textContent.slice(0,24)),
      messagesZ:getComputedStyle(document.querySelector("#chat-messages")).zIndex,
      slot:getComputedStyle(slot).display,slotZ:getComputedStyle(slot).zIndex,above};
  });
  assert.equal(stack.blocked.length,0,`弹层被遮挡: ${JSON.stringify(stack)}`);
  assert.ok(stack.rows>0,"模型弹层要有可点的行");
  assert.equal(stack.messagesZ,"auto","聊天内容层不得抬 z-index");
  assert.equal(stack.slot,"block","TNO 应激活背景槽位");
  assert.equal(stack.slotZ,"auto","压层靠 DOM 顺序，槽位不得写 z-index");
  assert.equal(stack.above,"messages","背景槽位必须在消息内容之下");
  await desktop.keyboard.press("Escape");
  await desktop.waitForFunction(()=>!document.querySelector("#model-pop"));
  await desktop.click(".app-sidebar .page-actions .primary");
  await desktop.waitForFunction(old=>location.href!==old&&!!document.querySelector("#chat-input"),{},a);
  const b=desktop.url();
  await desktop.waitForFunction(()=>document.getElementById("chat-input")?.value==="");
  await desktop.type("#chat-input","draft B");
  await desktop.goto(a);
  await desktop.waitForFunction(()=>document.getElementById("chat-input")?.value==="draft A");
  assert.deepEqual(await transcript(),live,"settled live and replay DOM text must match");
  await desktop.goto(b);
  await desktop.waitForFunction(()=>document.getElementById("chat-input")?.value==="draft B");
  await desktop.goto(a);
  await desktop.waitForFunction(()=>document.getElementById("chat-input")?.value==="draft A");
  assert.equal(desktop.url(),a);
  await desktop.$eval("#chat-input",el=>{el.focus();el.setSelectionRange(0,el.value.length);});
  await desktop.type("#chat-input","react-tool-read");
  await desktop.click("#btn-send");
  await desktop.waitForFunction(()=>[...document.querySelectorAll("#pending-dialog button")].some(button=>button.textContent==="Allow once")||document.querySelector("#chat-messages")?.textContent.includes("工具调用已完成"),{timeout:10000}).catch(async error=>{console.error(await desktop.$eval("#screen-chat",el=>el.textContent.slice(-1800)));throw error;});
  await desktop.evaluate(()=>[...document.querySelectorAll("#pending-dialog button")].find(button=>button.textContent==="Allow once")?.click());
  await desktop.waitForFunction(()=>document.querySelector("#chat-messages")?.textContent.includes("工具调用已完成"));
  await desktop.waitForFunction(()=>document.getElementById("btn-send")?.getAttribute("aria-label")==="发送");
  await desktop.waitForFunction(()=>document.querySelector(".tool-exec.ok .tool-out")?.textContent?.includes("isolated-read-ok"));
  const beforeReload=await transcript();
  await desktop.reload({waitUntil:"domcontentloaded"});await desktop.waitForSelector("#chat-input");
  assert.deepEqual(await transcript(),beforeReload,"tool-mediated replies also match history");
  await desktop.click("#btn-bang");
  await desktop.$eval("#chat-input",el=>{el.focus();el.setSelectionRange(0,el.value.length);});
  await desktop.type("#chat-input","printf 'react-bang-ok\\n'");
  await desktop.click("#btn-send");
  await desktop.waitForFunction(()=>document.querySelector(".tool-exec.bash .tool-out")?.textContent?.trim()==="react-bang-ok");
  await desktop.waitForSelector(".tool-exec.bash.ok");
  await desktop.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(registration=>!!registration?.active));
  await desktop.screenshot({path:"uploads/pi-react-desktop.png"});
  assert.deepEqual(errors,[]);
  const mobile=await browser.newPage();
  mobile.on("pageerror",error=>errors.push(error.message));
  await mobile.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await mobile.emulateMediaFeatures([{name:"prefers-color-scheme",value:"dark"}]);
  await mobile.goto(a);
  await mobile.waitForSelector("#chat-input");
  await mobile.click('button[aria-label="切换到日间模式"]');
  await mobile.waitForFunction(()=>document.documentElement.dataset.theme==="light");
  assert.equal(await mobile.$eval(".app-sidebar",el=>getComputedStyle(el).visibility),"hidden");
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
  await mobile.screenshot({path:"uploads/pi-react-mobile.png"});
  await mobile.click('button[aria-label="会话导航"]');
  await mobile.waitForFunction(()=>getComputedStyle(document.querySelector(".app-sidebar")).visibility==="visible");
  await mobile.screenshot({path:"uploads/pi-react-mobile-drawer.png"});
  assert.deepEqual(errors,[]);
  await verifyAndroidSnapshot(browser,snap,a,token);
  await desktop.setOfflineMode(true);
  await desktop.reload({waitUntil:"domcontentloaded"});
  await desktop.waitForSelector(".app-shell");
  console.log("PASS: compiled UI / real SDK stream / wheel and ResizeObserver / replay / two session URLs and drafts / desktop theme click / mobile drawer / Android snapshot / ZIP / offline browser shell / Android native JS bridge simulation");
} finally {
  await browser?.close();
  if(backend?.pid&&backend.exitCode===null){try{process.kill(-backend.pid,"SIGTERM");}catch{}}
  provider.closeAllConnections();provider.close();
  await rm(tmp,{force:true,recursive:true});
}

async function verifyAndroidSnapshot(browser,snap,url,token){
  const context=await browser.createBrowserContext();
  const page=await context.newPage();
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  try{
    await page.setRequestInterception(true);
    page.on("request",request=>{
      const pathname=new URL(request.url()).pathname;
      const key=pathname==="/"?"/index.html":pathname;
      const encoded=snap.files[key];
      const ext=path.extname(key);
      const type={".js":"application/javascript",".html":"text/html; charset=utf-8",".css":"text/css",".png":"image/png",".webmanifest":"application/manifest+json"}[ext]??"application/octet-stream";
      if(encoded)void request.respond({status:200,contentType:type,body:Buffer.from(encoded,"base64")});else void request.abort();
    });
    await page.evaluateOnNewDocument(()=>{
      let frames=[],current="";
      const state={open:false,sessionTitle:"新会话",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false};
      const hello={type:"hello",dev:false,state,history:[],models:[],historyVersion:{count:0,tailId:null,format:"paged-v1"}};
      const receive=(id,object)=>{
        const payload=JSON.stringify(object);frames=payload.match(/[\s\S]{1,13}/g)??[];
        const ack=window.__piSocketEvent(id,"message-file","fixture");
        if(ack!==true)throw new Error("Native frame was not acknowledged");
      };
      window.PiMobileAndroid={viewing:file=>{window.__viewing=file;}};
      window.PiSessionSocket={
        open(id,port){current=id;if(port!==Number(location.port))throw new Error("Wrong relay port");setTimeout(()=>{window.__piSocketEvent(id,"open","");receive(id,hello);},0);},
        send(id,data){if(current!==id)return;const msg=JSON.parse(data);if(msg.type!=="open")return;
          setTimeout(()=>receive(id,{...hello,requestId:msg.requestId,state:{...state,open:true,cwd:msg.cwd,sessionFile:msg.sessionFile,sessionTitle:"Android snapshot"},history:[{kind:"user",text:"Android 分片消息",historyId:"fixture-id",timestamp:"2026-01-01T00:00:00Z"}]}),0);},
        close(){current="";},
        readChunk(id,key){return id===current&&key==="fixture"?frames.shift()??"":"";},
      };
    });
    const target=new URL(url);target.searchParams.set("token",token);await page.goto(target.href);
    await page.waitForFunction(()=>document.querySelector(".msg-user")?.textContent==="Android 分片消息"&&!!window.__viewing);
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.getRegistrations().then(registrations=>registrations.length)),0);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
}
