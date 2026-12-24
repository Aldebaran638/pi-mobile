// Real host worker + fake OpenAI-compatible stream: live message_end carries stable historyId and raw usage; history matches.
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

if(process.argv[2]!=='isolated'){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-bill-id-'));
  const result=spawnSync(process.execPath,[import.meta.filename,'isolated',dir],{stdio:'inherit',env:{HOME:dir,PATH:process.env.PATH}});
  fs.rmSync(dir,{recursive:true,force:true});
  process.exit(result.status??1);
}
const home=process.argv[3];
assert.equal(os.homedir(),home);
const agent=path.join(home,'agent');
fs.mkdirSync(agent);
let modelRequests=0;
const model=http.createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req) body+=chunk;
  modelRequests++;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason,extra={})=>res.write(`data: ${JSON.stringify({id:'mock',object:'chat.completion.chunk',created:1,model:'work',choices:[{index:0,delta,finish_reason}],...extra})}\n\n`);
  emit({role:'assistant',content:'answer'},null);
  emit({},'stop',{usage:{prompt_tokens:120,completion_tokens:30,total_tokens:150,prompt_tokens_details:{cached_tokens:40}}});
  res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
fs.writeFileSync(path.join(agent,'models.json'),JSON.stringify({providers:{mock:{api:'openai-completions',baseUrl:`http://127.0.0.1:${model.address().port}/v1`,apiKey:'mock',models:[{id:'work',name:'work',input:['text'],cost:{input:1,output:2,cacheRead:0.1,cacheWrite:1.25}}]}}}));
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
const wait=async fn=>{for(let i=0;i<800;i++){const value=fn();if(value)return value;await sleep(30);}throw new Error('timeout');};
const sockets=[];
try{
  await wait(()=>ready);
  const token=fs.readFileSync(path.join(home,'.pi-mobile/token'),'utf8').trim();
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
  sockets.push(ws);
  const frames=[];
  ws.on('message',data=>frames.push(JSON.parse(data)));
  await wait(()=>frames.find(f=>f.type==='hello'));
  ws.send(JSON.stringify({type:'new-session',cwd:home,requestId:'new'}));
  const hello=await wait(()=>frames.find(f=>f.type==='hello'&&f.requestId==='new'));
  const file=hello.state.sessionFile;
  frames.length=0;
  ws.send(JSON.stringify({type:'prompt',text:'bill please'}));
  const event=await wait(()=>frames.find(f=>f.type==='event'&&f.event.type==='message_end'&&f.event.message?.role==='assistant'&&f.event.message?.usage));
  assert.equal(typeof event.event.historyId,'string','live message_end has stable historyId');
  assert.ok(event.event.historyId.length>0);
  assert.equal(event.event.message.model,'work');
  assert.equal(event.event.message.provider,'mock');
  assert.equal(event.event.message.stopReason,'stop');
  assert.equal(typeof event.event.message.usage.cost.total,'number');
  await wait(()=>frames.find(f=>f.type==='event'&&f.event.type==='agent_settled'));
  assert.ok(frames.indexOf(event)<frames.findIndex(f=>f.type==='event'&&f.event.type==='agent_settled'),'message_end must be broadcast before agent_settled');
  const response=await fetch(`http://127.0.0.1:${port}/api/history?sessionFile=${encodeURIComponent(file)}`,{headers:{Authorization:`Bearer ${token}`}});
  assert.equal(response.status,200);
  const page=await response.json();
  const historyAssistant=page.history.find(item=>item.kind==='assistant');
  assert.ok(historyAssistant,'persisted assistant item exists');
  assert.equal(historyAssistant.historyId,event.event.historyId,'live and history identity match');
  assert.deepEqual(historyAssistant.usage,event.event.message.usage,'raw usage preserved identically');
  assert.equal(historyAssistant.model,'work');
  assert.equal(historyAssistant.provider,'mock');
  assert.equal(historyAssistant.stopReason,'stop');
  assert.equal(modelRequests,1,'reading history does not call model again');
  console.log('PASS assistant identity: live historyId, raw usage/model/provider, matching persisted history');
}finally{
  for(const socket of sockets)socket.close();
  await worker.terminate();
  model.closeAllConnections();model.close();
  fs.rmSync(home,{recursive:true,force:true});
}
