// One-time operator console for an independent Ubuntu terminal. Never signal a process or take over a listener.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { releaseIds, releaseStore } from "../server/release-store.mjs";

const workspace = path.dirname(import.meta.dirname);
const home = os.homedir();
const service = "pi-mobile.service";
const unit = path.join(home, ".config/systemd/user", service);
const guardian = path.join(home, ".local/share/pi-mobile/guardian");
const base = "http://127.0.0.1:4781";

function owner() {
	const text = execFileSync("ss", ["-H", "-lntp", "sport = :4781"], { encoding: "utf8" }).trim();
	if (!text) return undefined;
	const matches = [...text.matchAll(/pid=(\d+),/g)];
	if (matches.length !== 1 || text.includes("\n")) throw new Error("无法唯一确认 4781 的监听者，请暂缓迁移。");
	return matches[0][1];
}

function checkLegacy(pid) {
	if (owner() !== pid) throw new Error("4781 的监听进程已变化，请勿继续操作。");
	const proc = `/proc/${pid}`;
	const argv = fs.readFileSync(`${proc}/cmdline`, "utf8").split("\0");
	const entry = path.join(workspace, "server/server.mts");
	if (fs.statSync(proc).uid !== process.getuid() || !argv.includes(entry) || !argv.includes("--import"))
		throw new Error("监听者不是预期的旧版 Pi Mobile，未做切换。");
	for (let current = process.ppid; current > 1;) {
		if (current === Number(pid)) throw new Error("不能从 Pi Mobile 内部交接，请在远程桌面打开 PowerShell。");
		const status = fs.readFileSync(`/proc/${current}/status`, "utf8");
		current = Number(status.match(/^PPid:\s*(\d+)/m)?.[1]);
		if (!Number.isInteger(current)) throw new Error("无法核实维护终端来源。");
	}
}

function systemctl(...args) {
	return execFileSync("systemctl", ["--user", ...args], {encoding:"utf8", timeout:20000}).trim();
}

async function idleSessions(get) {
	const response = await get("/api/sessions-all");
	if (!response.ok) throw new Error("无法读取旧版会话状态，未切换。");
	const { sessions } = await response.json();
	if (!Array.isArray(sessions) || sessions.some(row => row.running !== false))
		throw new Error("仍有运行中的会话或状态不明，请等所有会话结束后重试。");
	return sessions;
}

async function migrate() {
	const pid = process.argv[2];
	if (!process.stdin.isTTY || !process.stdout.isTTY || !/^[1-9]\d+$/.test(pid) || process.argv.length !== 3)
		throw new Error("需要在独立终端指定原 4781 进程号。");
	const token = fs.readFileSync(path.join(home,".pi-mobile/token"), "utf8").trim();
	if (!token) throw new Error("未找到原访问令牌。");
	const get = (route) => fetch(base + route, {headers:{Authorization:`Bearer ${token}`},redirect:"error", signal:AbortSignal.timeout(15000)});
	const store = releaseStore(home,workspace,path.dirname(workspace),"4781");
	const [fallback] = releaseIds(store);
	if (!fallback || !fs.existsSync(path.join(store,fallback,"mobile/frontend/dist/app.js"))) throw new Error("缺少首次回退快照。");
	if (owner()) checkLegacy(pid);
	systemctl("daemon-reload");
	if (systemctl("show",service,"-p","FragmentPath","--value") !== unit ||
		systemctl("show",service,"-p","ActiveState","--value") !== "inactive" ||
		!fs.readFileSync(unit,"utf8").includes(`ExecStart=/bin/bash ${guardian}/run.sh --supervise\n`))
		throw new Error("用户服务配置不符或已经启动，未重复启动。");
	if (owner()) {
		checkLegacy(pid);
		const sessions = await idleSessions(get);
		console.log(`旧服务已打开 ${sessions.filter(row=>row.open).length} 个已保存会话。旧版无法自动核对内存队列、问题、审批和终端。`);
		console.log("请在手机确认所有会话已空闲，排队内容和未答事项已处理或另存，终端可关闭。此后暂勿再发消息。");
		console.log(`接下来会打开 htop。仅当选中的是 ${pid} node 时，按 k，确认选中 15 SIGTERM，回车；进程消失后按 q。直接按 q 则放弃。`);
		const rl = createInterface({input:process.stdin, output:process.stdout});
		try {
			if ((await rl.question("已核对并同意短暂断线？输入 4781 继续，其他输入取消：")).trim() !== "4781") return;
		} finally { rl.close(); }
		checkLegacy(pid);
		await idleSessions(get);
		checkLegacy(pid);
		execFileSync("htop",["-p",pid],{stdio:"inherit"});
	}
	if (owner()) throw new Error("4781 仍在使用，未启动新服务。");
	console.log("端口已空闲，正在启动守护服务并验证新版。请保留此窗口。");
	systemctl("start",service);
	for (let i=0;i<90;i++) {
		await delay(1000);
		const main = systemctl("show",service,"-p","MainPID","--value");
		if (main === "0" || owner() !== main) continue;
		try {
			const response = await get("/api/state");
			if (!response.ok || typeof (await response.json()).open !== "boolean") continue;
			const app = await get("/app.js");
			if (app.ok && (await app.text()).includes("确认执行")) {
				console.log("4781 已就绪。请刷新手机页面，打开原会话的任务清单。4780 未改动。");
				return;
			}
		} catch { /* The private socket may still be changing during startup. */ }
	}
	throw new Error("尚未确认新版可用，请保留远程桌面，打开原地址查看恢复页。不要反复切换。");
}

if (process.argv[1] === import.meta.filename) {
	try { await migrate(); }
	catch (error) { console.error(error.message); process.exitCode = 1; }
}
