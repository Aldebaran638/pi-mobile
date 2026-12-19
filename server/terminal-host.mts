// PTY owner for one managed conversation. No model runtime, approvals, or command replay.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { Value } from "typebox/value";
import { PersistentTerminals } from "@earendil-works/pi-coding-agent/core/persistent-terminal";
import { activeMarker, endpoint, type Frame, type Operation, Owner, PROTOCOL, Request } from "./terminal-protocol.mts";

process.once("message", (owner: unknown) => {
	const socket = process.env.PI_MOBILE_SOCKET;
	if (!socket || !Value.Check(Owner, owner)) throw new Error("Invalid terminal owner");
	delete process.env.PI_MOBILE_SOCKET;
	serve(owner, path.dirname(socket));
});

function serve(owner: Owner, directory: string) {
	const socket = endpoint(directory, owner.file);
	const server = http.createServer();
	const hub = new WebSocketServer({ server, maxPayload: 1024 * 1024 });
	const id = owner.sessionId;
	const marker = activeMarker(owner.file, id);
	let stopping = false;
	const terminals = new PersistentTerminals(changed);
	let sent: ReturnType<typeof terminals.list> = [];
	let scheduled = false;
	let detachedAt = Date.now();

	function send(ws: WebSocket, frame: Frame) {
		if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
	}
	function snapshot(ws: WebSocket) {
		send(ws, { kind: "state", owner, list: terminals.list(id), results: terminals.completions(id) });
	}
	function clearIfSettled() {
		// Keep the marker until every shell has exited AND all pending results are in session history.
		if (stopping || terminals.active || terminals.completions(id).length) return;
		try { fs.rmSync(marker, { force: true }); } catch { /* Safer to warn on next open. */ }
	}
	function changed() {
		if (scheduled) return;
		scheduled = true;
		setImmediate(() => {
			scheduled = false;
			const list = terminals.list(id);
			// Pi replaces metadata on state changes. PTY output alone needs no push or model wake-up.
			if (list.length === sent.length && list.every((item, index) => item === sent[index])) return;
			sent = list;
			clearIfSettled();
			for (const ws of hub.clients) snapshot(ws);
		});
	}

	hub.on("connection", ws => {
		const reads = new Map<number, AbortController>();
		ws.on("error", () => ws.terminate());
		ws.on("close", () => {
			detachedAt = Date.now();
			for (const read of reads.values()) read.abort();
		});
		async function dispatch(seq: number, op: Operation) {
			switch (op.kind) {
				case "open": {
					fs.mkdirSync(path.dirname(marker), { recursive: true, mode: 0o700 });
					fs.writeFileSync(marker, "", { mode: 0o600 });
					try { return terminals.open(id, { name: op.name, description: op.description, cwd: op.cwd }, op.shell); }
					finally { clearIfSettled(); }
				}
				case "execute": return terminals.execute(id, op.id, op.command);
				case "write": return terminals.write(id, op.id, op.data);
				case "preview": return terminals.preview(id, op.id);
				case "close": return terminals.close(id, op.id);
				case "read": {
					const controller = new AbortController();
					reads.set(seq, controller);
					try { return await terminals.read(id, op.id, op.offset, op.waitMs, controller.signal); }
					finally { reads.delete(seq); }
				}
				case "cancel": return reads.get(op.request)?.abort();
				case "reported": {
					terminals.markReported(op.ids);
					clearIfSettled();
					for (const peer of hub.clients) snapshot(peer);
					return;
				}
				case "retire": {
					// Only a worker with no live shell asks for this; shells would lose their PTY.
					if (terminals.active) throw new Error("无法重建终端进程：仍有存活终端");
					stopping = true;
					fs.rmSync(marker, { force: true });
					// 先把回答发回去再退场，否则工作进程只会看到连接断开。
					setTimeout(() => {
						server.close();
						fs.rmSync(`${socket}.json`, { force: true });
						void terminals.closeAll().finally(() => process.exit());
					}, 300);
					return;
				}
			}
		}
		ws.on("message", async raw => {
			let message: unknown;
			try { message = JSON.parse(String(raw)); } catch { return ws.close(1002); }
			if (!Value.Check(Request, message)) return ws.close(1002);
			const { seq, op } = message;
			try {
				const value = await dispatch(seq, op);
				if (op.kind === "open" || op.kind === "execute" || op.kind === "close") snapshot(ws);
				send(ws, { kind: "reply", seq, value });
			} catch (error) {
				send(ws, { kind: "reply", seq, error: String(error) });
			}
		});
		snapshot(ws);
	});
	server.listen(socket, () => {
		const manifest = `${socket}.json`;
		fs.writeFileSync(`${manifest}.tmp`, JSON.stringify({ ...owner, protocol: PROTOCOL }), { mode: 0o600 });
		fs.renameSync(`${manifest}.tmp`, manifest);
		process.send?.("ready", () => process.disconnect());
	});
	// A worker disconnect is expected during handoff; only loss of the guardian ends live PTYs.
	const timer = setInterval(() => {
		const gone = !fs.existsSync(directory) || (process.platform === "linux" && !fs.existsSync(`/proc/${process.argv[2]}`));
		if (!gone && (hub.clients.size || terminals.active || terminals.completions(id).length || Date.now() - detachedAt < 300000)) return;
		stopping = true;
		clearInterval(timer);
		server.close();
		fs.rmSync(`${socket}.json`, { force: true });
		void terminals.closeAll().finally(() => process.exit());
	}, 2000);
}
