// Simulate the operator console in a child with no real system manager, service, network or signals.
import assert from "node:assert/strict";
import cp from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { releaseStore } from "../server/release-store.mjs";

const workspace = path.dirname(import.meta.dirname);
const tool = path.join(workspace,"tools/first-start.mjs");
const legacy = "99999999";
const unit = ".config/systemd/user/pi-mobile.service";
if (process.argv[1] === import.meta.filename) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(),"pm-first-start-"));
	try {
		const store = releaseStore(home,workspace,path.dirname(workspace),"4781");
		fs.mkdirSync(path.join(store,"build-123456/mobile/frontend/dist"),{recursive:true});
		fs.writeFileSync(path.join(store,"build-123456/mobile/frontend/dist/app.js"),"test");
		fs.writeFileSync(path.join(store,"healthy.json"),'["build-123456"]');
		fs.writeFileSync(path.join(home,".pi-mobile/token"),"fixture");
		fs.mkdirSync(path.dirname(path.join(home,unit)),{recursive:true});
		fs.writeFileSync(path.join(home,unit),`ExecStart=/bin/bash ${home}/.local/share/pi-mobile/guardian/run.sh --supervise\n`);
		for (const [scenario,expected] of [["busy","运行中的会话"],["race","运行中的会话"],["wrong","监听进程已变化"],["quit","仍在使用"],["success","4781 已就绪"],["free","4781 已就绪"],["cancel","其他输入取消"]]) {
			const result = cp.spawnSync(process.execPath,["--import",import.meta.url,tool,legacy],{
				env:{HOME:home,SCENARIO:scenario,PATH:"/nonexistent"},input:scenario==="cancel"?"n\n":"4781\n",encoding:"utf8",timeout:8000,
			});
			assert.ok((result.stdout+result.stderr).includes(expected),`${scenario}: ${result.stderr} ${result.stdout}`);
			assert.equal(result.stdout.includes("MOCK_START"),["success","free"].includes(scenario));
			assert.equal(result.stdout.includes("MOCK_HTOP"),["success","quit"].includes(scenario));
		}
		console.log("PASS manual cutover guards: wrong process, busy sessions, late activity, operator cancellation, occupied port, successful start and retry");
	} finally {fs.rmSync(home,{recursive:true,force:true});}
} else if(process.argv[1] === tool) {
	const scenario = process.env.SCENARIO;
	let pid = scenario==="wrong"?"123":scenario==="free"?undefined:legacy;
	let reads = 0;
	process.stdin.isTTY = process.stdout.isTTY = true;
	const stat = fs.statSync;
	const read = fs.readFileSync;
	fs.statSync = (file,...args)=>file===`/proc/${legacy}`?{uid:process.getuid()}:stat(file,...args);
	fs.readFileSync = (file,...args)=>file===`/proc/${legacy}/cmdline`?`node\0--import\0loader\0${workspace}/server/server.mts\0`:read(file,...args);
	cp.execFileSync=(program,args)=>{
		if(program==="ss")return pid?`node,pid=${pid},fd=6`:"";
		if(program==="htop"){
			assert.deepEqual(args,["-p",legacy]);
			console.log("MOCK_HTOP");
			if(scenario==="success")pid=undefined;
			return "";
		}
		assert.equal(program,"systemctl");
		assert.equal(args[0],"--user");
		if(args[1]==="daemon-reload")return "";
		if(args[1]==="show")return {ActiveState:"inactive",FragmentPath:path.join(os.homedir(),unit),MainPID:"456"}[args[4]];
		assert.deepEqual(args,["--user","start","pi-mobile.service"]);
		assert.equal(pid,undefined);
		console.log("MOCK_START");
		pid="456";
		return "";
	};
	syncBuiltinESMExports();
	globalThis.fetch = async url=>{
		if(url.endsWith("/api/sessions-all"))return Response.json({sessions:[{open:true,running:scenario==="busy"|| (scenario==="race" && ++reads>1)}]});
		if(url.endsWith("/api/state"))return Response.json({open:false});
		assert.ok(url.endsWith("/app.js"));
		return new Response("确认执行");
	};
}
