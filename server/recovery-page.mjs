// Outage-only HTTP handler. It must not import the worker, React, or the Pi source resolver.
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const page = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pi Mobile · 恢复</title><style>body{color-scheme:light dark;background:Canvas;color:CanvasText;font:16px/1.6 system-ui;margin:12vh auto;padding:1em;max-width:32em}button,input{font:inherit;padding:.6em;margin:.3em 0}input{width:100%;box-sizing:border-box}pre{white-space:pre-wrap}</style>
<h2>Pi Mobile · 服务恢复</h2><p>后端暂不可用。这里只会恢复服务，不会重跑会话里的命令。</p>
<input type="password" id="token" autocomplete="off" aria-label="访问令牌" placeholder="输入已有访问令牌" hidden>
<pre id="report" role="status">正在检查…</pre>
<button data-command="status">刷新状态</button> <button data-command="retry">重新验证源码</button> <button data-command="rollback">恢复快照</button>
<script>
const token=document.getElementById('token'),report=document.getElementById('report');
try{token.value=localStorage.getItem('pi-mobile-token')||''}catch{}
async function request(command){
 try{
  const response=await fetch('/_recovery/'+command,{method:command==='status'?'GET':'POST',headers:{Authorization:'Bearer '+token.value},cache:'no-store'});
  if(response.status===401){token.hidden=false;report.textContent='请填写访问令牌后刷新状态。';return;}
  if(response.status===404){location.replace('/'+location.hash);return;}
  const result=await response.json();report.textContent=result.log.join('\\n');
  if(result.busy)setTimeout(()=>request('status'),2500);
 }catch{report.textContent='连接中断，请刷新状态或重新打开首页。'}
}
for(const button of document.querySelectorAll('button'))button.onclick=()=>request(button.dataset.command);
request('status');</script></html>`;

function authenticated(req) {
	try {
		const token = fs.readFileSync(path.join(os.homedir(), ".pi-mobile/token"), "utf8").trim();
		const expected = Buffer.from(`Bearer ${token}`);
		const received = Buffer.from(req.headers.authorization ?? "");
		return token.length > 0 && expected.length === received.length && timingSafeEqual(expected, received);
	} catch {
		return false;
	}
}

export function createRecoveryPage({ available, busy, request }) {
	const log = [];
	// Only supervisor-authored events. Do not send child stderr, paths, model errors or argv to the phone.
	function record(message) {
		log.push(`${new Date().toISOString().slice(11, 19)} UTC · ${message}`);
		if (log.length > 12) log.shift();
	}
	const server = http.createServer((req, res) => {
		res.setHeader("Connection", "close");
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
		);
		const url = req.url.split("?")[0];
		if (req.method === "GET" && ["/", "/index.html", "/_recovery"].includes(url)) {
			res.writeHead(503, { "Content-Type": "text/html; charset=utf-8" });
			return res.end(page);
		}
		if (!url.startsWith("/_recovery/")) return res.writeHead(503).end();
		if (!authenticated(req)) return res.writeHead(401).end();
		if (available()) return res.writeHead(404).end();
		if (req.method === "POST" && (url === "/_recovery/retry" || url === "/_recovery/rollback")) {
			if (!busy()) request(url.endsWith("retry") ? "retry" : "rollback");
		} else if (req.method !== "GET" || url !== "/_recovery/status") return res.writeHead(404).end();
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({ busy: busy(), log }));
	});
	return { record, accept: (socket) => server.emit("connection", socket) };
}
