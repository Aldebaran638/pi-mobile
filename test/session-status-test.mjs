// Run the real server in a disposable worker with a private home and a loopback model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {Worker} from 'node:worker_threads';
import {WebSocket} from 'ws';

import {spawnSync} from 'node:child_process';

// os.homedir() in worker threads may consult the parent process environment.
if(process.argv[2] !== 'isolated'){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-status-'));
  const result=spawnSync(process.execPath,[import.meta.filename,'isolated',dir],{stdio:'inherit',env:{HOME:dir,PATH:process.env.PATH}});
  fs.rmSync(dir,{recursive:true,force:true});
  process.exit(result.status??1);
}
const home=process.argv[3];
assert.equal(os.homedir(),home);
const agent=path.join(home,'agent');
fs.mkdirSync(agent);
const model=http.createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req) body+=chunk;
  const request=JSON.parse(body);
  const last=request.messages.at(-1);
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason)=>res.write(`data: ${JSON.stringify({id:'test',object:'chat.completion.chunk',created:1,model:request.model,choices:[{index:0,delta,finish_reason}]})}\n\n`);
  emit({role:'assistant',content:'answer'},null);
  emit({},JSON.stringify(last).includes('cut-short')?'length':'stop');
  res.end('data: [DONE]\n\n');
});
model.listen(0,'127.0.0.1');
await once(model,'listening');
fs.writeFileSync(path.join(agent,'models.json'),JSON.stringify({providers:{mock:{api:'openai-completions',baseUrl:`http://127.0.0.1:${model.address().port}/v1`,apiKey:'mock',models:[{id:'work',name:'work',input:['text']}]}}}));
fs.writeFileSync(path.join(agent,'settings.json'),JSON.stringify({defaultProvider:'mock',defaultModel:'work'}));
const probe=http.createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const port=probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const worker=new Worker(new URL('../server/server.mts',import.meta.url),{
  execArgv:['--import',new URL('../../packages/coding-agent/src/experimental/source-resolver.ts',import.meta.url).href],
  env:{HOME:home,PATH:process.env.PATH,PI_CODING_AGENT_DIR:agent,PI_OFFLINE:'1',PI_MOBILE_PORT:String(port),PI_MOBILE_HOST:'127.0.0.1'},stdout:true,
});
let ready=false;
worker.stdout.on('data',chunk=>{if(String(chunk).includes('local:'))ready=true;});
const wait=async fn=>{
  for(let i=0;i<600;i++){const value=fn();if(value)return value;await sleep(30);}
  throw new Error(`timeout: ${fn}`);
};
const sockets=[];
try{
  await wait(()=>ready);
  const token=fs.readFileSync(path.join(home,'.pi-mobile/token'),'utf8').trim();
  async function connect(){
    const ws=new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
    sockets.push(ws);
    const frames=[];
    ws.on('message',data=>frames.push(JSON.parse(data)));
    await wait(()=>frames.find(f=>f.type==='hello'));
    return {frames,send:m=>ws.send(JSON.stringify(m))};
  }
  const phone=await connect(),observer=await connect();
  phone.send({type:'new-session',cwd:home,requestId:'new'});
  const hello=await wait(()=>phone.frames.find(f=>f.type==='hello'&&f.requestId==='new'));
  const file=hello.state.sessionFile;
  assert.equal(hello.state.model?.provider,'mock');
  async function snapshot(){
    const response=await fetch(`http://127.0.0.1:${port}/api/sessions-all?limit=5`,{headers:{Authorization:`Bearer ${token}`}});
    assert.equal(response.status,200);
    const row=(await response.json()).sessions.find(s=>s.path===file);
    assert.ok(row);
    return row;
  }
  for(const [text,phase] of [['normal','ended'],['cut-short','interrupted']]){
    observer.frames.length=0;
    phone.send({type:'prompt',text});
    const flips=()=>observer.frames.filter(f=>f.type==='session_status'&&f.sessionFile===file);
    await wait(()=>flips().some(f=>f.phase==='running'));
    const end=await wait(()=>flips().find(f=>!f.running));
    assert.equal(end.phase,phase);
    const row=await snapshot();
    assert.equal(row.phase,phase);
    assert.deepEqual(row.pending,end.pending);
    assert.equal(row.interrupted,phase==='interrupted');
  }
  phone.send({type:'task-edit',sessionFile:file,requestId:'add',revision:hello.board.revision,edit:{list:'project',change:{kind:'add',text:'demo'}}});
  const added=await wait(()=>phone.frames.find(f=>f.type==='task-result'&&f.requestId==='add'));
  assert.ifError(added.error);
  phone.send({type:'task-edit',sessionFile:file,requestId:'block',revision:added.board.revision,edit:{list:'project',change:{kind:'status',id:added.board.project[0].id,status:'blocked'}}});
  const blocked=await wait(()=>observer.frames.find(f=>f.type==='session_status'&&f.pending?.blocked===1));
  assert.deepEqual(blocked.pending,(await snapshot()).pending);
  assert.ok(!JSON.stringify(blocked).includes('demo'));
  console.log('PASS: running, ended, interrupted, live blocked count and matching HTTP snapshot');
}finally{
  for(const socket of sockets)socket.close();
  await worker.terminate();
  model.closeAllConnections();model.close();
}
