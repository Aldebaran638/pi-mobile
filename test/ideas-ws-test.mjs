// The session channel now stores ideas by directory: a save lands in <cwd>/.pi/ideas/ideas.json, and a
// request that claims a different directory than the session's own is refused.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "../node_modules/ws/index.js";
import { SessionManager } from "@earendil-works/pi-coding-agent";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "ideas-ws-"));
const home = path.join(root, "home"), agent = path.join(root, "agent"), cwd = path.join(root, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(agent,"models.json"), JSON.stringify({providers:{stub:{baseUrl:"http://127.0.0.1:1/v1",api:"openai-completions",apiKey:"s",models:[{id:"local"}]}}}));
fs.writeFileSync(path.join(agent,"settings.json"), JSON.stringify({defaultProvider:"stub",defaultModel:"local"}));
const probe = http.createServer().listen(0,"127.0.0.1"); await once(probe,"listening");
const port = probe.address().port; await new Promise(r=>probe.close(r));
const worker = spawn(process.execPath, ["--import","file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts",path.join(import.meta.dirname, "..", "server", "server.mts")],
  { env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_WORKSPACE: path.resolve(import.meta.dirname, "..") } });
let log=""; worker.stdout.on("data",c=>log+=c); worker.stderr.on("data",c=>log+=c);
try {
  for (let i=0;i<120 && !log.includes("local:");i++) await sleep(200);
  const token = fs.readFileSync(path.join(home,".pi-mobile/token"),"utf8").trim();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
  await once(ws,"open");
  const inbox=[]; ws.on("message",raw=>inbox.push(JSON.parse(String(raw))));
  const manager = SessionManager.create(cwd, path.join(agent,"sessions"));
  manager.appendMessage({role:"user",content:"起点",timestamp:Date.now()});
  const file = manager.getSessionFile();
  ws.send(JSON.stringify({type:"open",cwd,sessionFile:file}));
  const take=(type)=>{const i=inbox.findIndex(m=>m.type===type); if(i<0)throw new Error(`no ${type}: ${JSON.stringify(inbox).slice(0,200)}`); return inbox.splice(i,1)[0];};
  for(let i=0;i<50 && !inbox.some(m=>m.type==="hello"&&m.state?.open);i++) await sleep(100);
  take("hello");
  const ask=(payload)=>new Promise((res,rej)=>{const id=`r${Math.random()}`; ws.send(JSON.stringify({...payload,requestId:id})); const t=setInterval(()=>{const i=inbox.findIndex(m=>m.requestId===id); if(i>=0){clearInterval(t);res(inbox.splice(i,1)[0]);}},50); setTimeout(()=>{clearInterval(t);rej(new Error("timeout"));},8000);});
  const empty=await ask({type:"ideas-get",cwd,sessionFile:file});
  if(!empty.snapshot||empty.snapshot.items.length!==0) throw new Error("初始应为空池: "+JSON.stringify(empty));
  const saved=await ask({type:"ideas-save",cwd,sessionFile:file,change:{revision:empty.snapshot.revision,items:[{id:"a".repeat(32),text:"目录级灵感"}]}});
  if(saved.snapshot.items.length!==1) throw new Error("保存失败: "+JSON.stringify(saved));
  const file2=path.join(cwd,".pi","ideas","ideas.json");
  if(!fs.existsSync(file2)) throw new Error("没有写到 <cwd>/.pi/ideas");
  // 直接打开 #/ideas 时这个连接没有 open 任何会话：仍要能按目录读到池。
  const idle=await ask({type:"ideas-get",cwd,sessionFile:file});
  if(idle.error||idle.snapshot?.items?.length!==1) throw new Error("未打开会话时应能按目录读池: "+JSON.stringify(idle).slice(0,200));
  // 会话目录之外的文件不认，避免拿任意路径读别处的池。
  const outside=path.join(root,"fake.jsonl");
  fs.writeFileSync(outside,JSON.stringify({type:"session",id:"x",cwd})+"\n");
  const outsideReply=await ask({type:"ideas-get",cwd,sessionFile:outside});
  const outsideMessage = outsideReply.type === "error" ? outsideReply.message : outsideReply.error ?? "";
  if(!/不匹配/.test(String(outsideMessage))) throw new Error("会话目录外的文件应被拒: "+JSON.stringify(outsideReply).slice(0,160));

  const wrong=await ask({type:"ideas-get",cwd:path.join(root,"elsewhere"),sessionFile:file});
  const refused = wrong.type==="error" ? wrong.message : wrong.error ?? "";
  if(!/不匹配/.test(String(refused))) throw new Error("错目录应被拒: "+JSON.stringify(wrong));
  // An attachment is written under the directory's own ideas folder, and a wrong directory is refused.
  const upload = async (target) => fetch(`http://127.0.0.1:${port}/api/apps/ideas/file`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ sessionFile: file, cwd: target, name: "a.png", mime: "image/png",
      data: Buffer.from("hello").toString("base64") }),
  });
  const savedFile = await upload(cwd);
  if (savedFile.status !== 200) throw new Error(`上传应成功：${savedFile.status} ${await savedFile.text()}`);
  const stored = await savedFile.json();
  if (!stored.path.startsWith(path.join(cwd, ".pi", "ideas", "files"))) throw new Error(`附件应落在目录内：${stored.path}`);
  if (!fs.existsSync(stored.path)) throw new Error("附件没有真的写盘");
  if (stored.size !== 5) throw new Error(`体积不对：${stored.size}`);
  const wrongDir = await upload(path.join(root, "elsewhere"));
  if (wrongDir.status !== 400) throw new Error(`错目录应被拒：${wrongDir.status}`);

  console.log("ideas-ws: 按 cwd 读写在会话通道生效，错目录被拒，附件落在目录内");
} finally { worker.kill("SIGTERM"); }
process.exit(0);
