// 压缩取消后按钮卡死回归测试(确定性, 不走 LLM 总结)。
// 复现: 触发压缩 → 取消 → 服务器在 compaction_end 时的 state 广播必须 compacting:false,
// 否则 stale 的 true 会盖掉客户端刚置的 false, 按钮永久转圈、再点无反应。
// 用 bang 输出 90k 字符把会话垫过 20k token 门槛(可压缩), 然后 compact 立即 abort。
import WebSocket from "ws";
import { readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
const PORT = process.env.PI_MOBILE_TEST_PORT || 4783;
const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const DIR = "/tmp/pi-compact-cancel"; rmSync(DIR, {recursive:true, force:true}); mkdirSync(DIR, {recursive:true}); writeFileSync(DIR+"/README.md", "# c\n");
const fail=(m)=>{console.error("FAIL —",m);process.exit(1);};
const timeout=setTimeout(()=>fail("timeout 90s"),90000);
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
const ws=new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
let step="close", gotCompactionStart=false, sawEndState=null;
ws.on("open",()=>ws.send(JSON.stringify({type:"close"})));
ws.on("message",(b)=>{
	const p=JSON.parse(b.toString());
	if(step==="close"){if(p.type==="hello"){step="open";ws.send(JSON.stringify({type:"open",cwd:DIR}));}return;}
	if(step==="open"&&p.type==="hello"&&p.state?.open){
		log("用 bang 输出 90k 字符垫大会话…");
		ws.send(JSON.stringify({type:"prompt",text:"!yes a | head -c 90000"}));step="pad";return;
	}
	if(step==="pad"&&p.type==="bash_result"){
		log("bash 完成, 触发 compact 并立即 abort");
		ws.send(JSON.stringify({type:"compact"}));ws.send(JSON.stringify({type:"abort"}));step="compacting";return;
	}
	if(step==="compacting"){
		if(p.type==="event"&&p.event.type==="compaction_start"){gotCompactionStart=true;log("收到 compaction_start(压缩确实开始了)");}
		if(p.type==="state"){sawEndState=p.compacting;log("收到 state 广播, compacting =",p.compacting);
			if(gotCompactionStart){ // compaction_start 之后的 state 广播就是 compaction_end 触发的
				log(sawEndState===false?"PASS 取消压缩后 state 广播 compacting:false(按钮会复位)":"FAIL 取消压缩后 state 广播 compacting 仍是 true(按钮会卡死)");
				clearTimeout(timeout);ws.close();process.exit(sawEndState===false?0:1);
			}
		}
	}
});
ws.on("error",(e)=>fail("ws error: "+e.message));
