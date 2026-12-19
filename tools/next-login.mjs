// Opt-in first installation only. No systemctl, port takeover, background watcher or signals to live services.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { releaseIds, releaseStore } from "../server/release-store.mjs";
import { preflight } from "./preflight.mjs";

const workspace = path.dirname(import.meta.dirname);
const core = path.resolve(process.env.PI_SOURCE || path.dirname(workspace));
const home = os.homedir();
const service = path.join(home, ".config/systemd/user/pi-mobile.service");
const link = path.join(path.dirname(service), "default.target.wants/pi-mobile.service");
const guardian = path.join(home, ".local/share/pi-mobile/guardian");
const store = releaseStore(home, workspace, core, "4781");

const deferred = process.argv[2] === "--enable-next-login";
if (process.argv.length !== 3 || (!deferred && process.argv[2] !== "--stage-only")) {
	throw new Error("需要明确选择 --stage-only 或 --enable-next-login。未修改任何配置。");
}
if (process.env.XDG_CONFIG_HOME && path.resolve(process.env.XDG_CONFIG_HOME) !== path.join(home,".config")) {
	throw new Error("用户服务目录不是默认路径，请手动核对后再安装。");
}
for (const target of [link, service, guardian, store]) {
	// Refuse dangling links too. A failed first install must not silently replace existing service configuration.
	if (fs.lstatSync(target, { throwIfNoEntry: false })) throw new Error(`目标已存在，未覆盖：${target}`);
}

await preflight(source => {
	const ids = releaseIds(source);
	if (ids.length !== 1) throw new Error("预检没有生成唯一的可用快照");
	const [id] = ids;
	fs.mkdirSync(path.dirname(store), { recursive: true, mode: 0o700 });
	if (deferred) fs.mkdirSync(path.dirname(link), { recursive: true, mode: 0o700 });
	fs.mkdirSync(store, { mode: 0o700 });
	let prepared = false;
	try {
		fs.cpSync(path.join(source,id),path.join(store,id),{recursive:true,verbatimSymlinks:true});
		fs.writeFileSync(path.join(store,"healthy.json"),JSON.stringify([id]),{flag:"wx",mode:0o600,flush:true});
		execFileSync(process.execPath,[path.join(import.meta.dirname,"prepare-service.mjs")],{cwd:workspace});
		prepared = true;
		execFileSync("systemd-analyze",["--user","verify",service],{stdio:"inherit"});
		// This is the only activation change. Do it last and let systemd pick it up at its next normal startup.
		if (deferred) fs.symlinkSync("../pi-mobile.service", link);
	} catch (error) {
		if (prepared) {
			fs.unlinkSync(service);
			fs.rmSync(guardian,{recursive:true,force:true});
		}
		fs.rmSync(store,{recursive:true,force:true});
		throw error;
	}
});
console.log(deferred
	? "已为下次用户服务启动准备 4781 和首份回退快照。当前服务未切换，请勿为此强制退出 WSL。"
	: "已准备独立守护入口、服务文件和首份回退快照。未启用自启动，未启动、停止或切换服务。");
