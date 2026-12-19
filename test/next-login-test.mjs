// Deferred installation uses a disposable HOME. Never contact the user manager or listen on the real service port.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { releaseIds, releaseStore } from "../server/release-store.mjs";

const root = path.dirname(import.meta.dirname);
const home = fs.mkdtempSync(path.join(os.tmpdir(),"mobile-next-login-"));
const workspace = path.join(home,"mobile");
const core = path.dirname(root);
const env = { HOME:home, PATH:process.env.PATH, PI_SOURCE:core, PI_OFFLINE:"1", XDG_RUNTIME_DIR:path.join(home,"runtime") };
const unit = path.join(home,".config/systemd/user/pi-mobile.service");
const link = path.join(path.dirname(unit),"default.target.wants/pi-mobile.service");
const guardian = path.join(home,".local/share/pi-mobile/guardian");
const store = releaseStore(home, workspace, core, "4781");
const command = (...args) => execFileSync(process.execPath,["tools/next-login.mjs",...args],{cwd:workspace,env,stdio:"pipe",timeout:150000});
try {
	for (const name of ["run.sh","tools","server","themes","docs/requirements.md","test/ui-bridge-test.mts","test/checklist-test.mts","frontend/src","frontend/public","frontend/tools","frontend/test","frontend/tsconfig.json","frontend/vite.config.ts","frontend/index.html","frontend/package.json"]) {
		fs.cpSync(path.join(root,name),path.join(workspace,name),{recursive:true});
	}
	for (const name of ["node_modules","frontend/node_modules"]) fs.symlinkSync(path.join(root,name),path.join(workspace,name));
	assert.throws(()=>command(), /需要明确选择/);
	assert.equal(fs.existsSync(unit),false);
	fs.mkdirSync(path.dirname(link),{recursive:true});
	fs.symlinkSync("../missing.service",link);
	assert.throws(()=>command("--enable-next-login"),/目标已存在/);
	assert.equal(fs.readlinkSync(link),"../missing.service");
	fs.unlinkSync(link);
	const entry = path.join(workspace,"server/server.mts");
	fs.renameSync(entry,entry+".saved");
	assert.throws(()=>command("--enable-next-login"),/隔离验证失败/);
	for (const target of [link,unit,guardian,store]) assert.equal(fs.existsSync(target),false);
	fs.renameSync(entry+".saved",entry);
	fs.mkdirSync(env.XDG_RUNTIME_DIR,{mode:0o700});
	const stagingHome = path.join(home,"stage-only");
	fs.mkdirSync(stagingHome,{mode:0o700});
	execFileSync(process.execPath,["tools/next-login.mjs","--stage-only"],{cwd:workspace, env:{...env, HOME:stagingHome}, timeout:150000});
	assert.ok(fs.existsSync(path.join(stagingHome,".config/systemd/user/pi-mobile.service")));
	assert.equal(fs.lstatSync(path.join(stagingHome,".config/systemd/user/default.target.wants/pi-mobile.service"),{throwIfNoEntry:false}),undefined);
	assert.equal(releaseIds(releaseStore(stagingHome,workspace,core,"4781")).length,1);
	assert.equal(fs.existsSync(path.join(stagingHome,".pi-mobile/token")),false);
	console.log("PASS manual maintenance stages a fallback and unit but does not enable startup");
	command("--enable-next-login");
	assert.equal(fs.realpathSync(link),unit);
	assert.ok(fs.readFileSync(unit,"utf8").includes("Environment=PI_MOBILE_PORT=4781"));
	assert.equal(fs.existsSync(path.join(home,".pi-mobile/token")),false);
	assert.equal(fs.existsSync(path.join(workspace,"frontend/dist")),false);
	assert.equal(releaseIds(store).length,1);
	assert.throws(()=>command("--enable-next-login"),/目标已存在/);
	console.log("PASS opt-in only, duplicate refusal, bad source leaves no service, isolated unit verification and seeded snapshot");

	// Exercise the first login under a random port, with the source damaged after staging.
	fs.renameSync(store,releaseStore(home,workspace,core,"0"));
	fs.writeFileSync(entry,"not ! valid");
	const child = spawn("bash",["run.sh","--supervise"],{cwd:guardian,env:{...env,PI_MOBILE_PORT:"0",PI_MOBILE_HOST:"127.0.0.1",PI_MOBILE_WORKSPACE:workspace}});
	let output="";
	for (const stream of [child.stdout,child.stderr]) stream.on("data",chunk=>{output+=chunk;});
	try {
		for(let i=0;i<400 && !output.includes("Ready ") && child.exitCode===null;i++) await delay(75);
		const port=output.match(/Ready (\d+) worker/)?.[1];
		assert.ok(port && output.includes("from snapshot"),output);
		assert.equal((await fetch(`http://127.0.0.1:${port}/app.js`)).status,200);
		assert.equal((await fetch(`http://127.0.0.1:${port}/api/state`)).status,401);
		assert.equal(fs.readFileSync(entry,"utf8"),"not ! valid");
		console.log("PASS first boot with damaged source uses the preflight snapshot without touching the workspace");
	} finally {
		if (child.exitCode===null && !child.signalCode) {child.kill(); await once(child,"exit");}
	}
} finally {
	fs.rmSync(home,{recursive:true,force:true});
}
