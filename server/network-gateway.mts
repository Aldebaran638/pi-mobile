// Controlled egress for dev containers: every connection is checked against the two-layer rules before it leaves.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { Decision, NetworkRules } from "./network-rules.mts";

export interface Rejection {
	at: string;
	container: string;
	target: string;
	reason: string;
	source: Decision["source"];
}

/** Read the SNI host name from a TLS ClientHello, or undefined when the buffer is not one. */
export function parseClientHelloSni(data: Buffer): string | undefined {
	if (data.length < 44 || data[0] !== 0x16 || data[5] !== 0x01) return undefined;
	let offset = 9 + 2 + 32; // version + random
	const sessionLength = data[offset];
	if (sessionLength === undefined) return undefined;
	offset += 1 + sessionLength;
	const cipherLength = data.readUInt16BE(offset);
	offset += 2 + cipherLength;
	const compressionLength = data[offset];
	if (compressionLength === undefined) return undefined;
	offset += 1 + compressionLength;
	if (offset + 2 > data.length) return undefined;
	const extensionsLength = data.readUInt16BE(offset);
	offset += 2;
	const end = Math.min(data.length, offset + extensionsLength);
	while (offset + 4 <= end) {
		const type = data.readUInt16BE(offset);
		const length = data.readUInt16BE(offset + 2);
		offset += 4;
		if (type === 0x0000) {
			const listLength = data.readUInt16BE(offset);
			const entryType = data[offset + 2];
			const nameLength = data.readUInt16BE(offset + 3);
			if (entryType !== 0 || nameLength === 0 || offset + 5 + nameLength > data.length) return undefined;
			// listLength is only read to keep the offset arithmetic honest for malformed input.
			return listLength >= 3 ? data.subarray(offset + 5, offset + 5 + nameLength).toString("latin1").toLowerCase() : undefined;
		}
		offset += length;
	}
	return undefined;
}

export interface GatewayOptions {
	rules: NetworkRules;
	/** Container name used for addresses that were never registered (a gateway dedicated to one container). */
	defaultContainer?: string;
	/** Where rejected attempts are appended; omit to keep them in memory only. */
	logPath?: string;
	/** Called for every rejection so the phone can show the target, time and reason. */
	onRejection?: (entry: Rejection) => void;
}

/** One proxy process serves every container; the source address decides which container's rules apply. */
export class NetworkGateway {
	private readonly rules: NetworkRules;
	private readonly logPath?: string;
	private readonly onRejection?: (entry: Rejection) => void;
	private readonly byAddress = new Map<string, string>();
	private readonly defaultContainer?: string;
	private readonly recent: Rejection[] = [];
	private server?: http.Server;
	private port = 0;

	constructor(options: GatewayOptions) {
		this.rules = options.rules;
		this.logPath = options.logPath;
		this.onRejection = options.onRejection;
		this.defaultContainer = options.defaultContainer;
	}

	/** Bind a container's address once it is running, so its rules apply to its own connections. */
	register(container: string, address: string): void {
		this.byAddress.set(address, container);
	}

	unregister(container: string): void {
		for (const [address, name] of this.byAddress) if (name === container) this.byAddress.delete(address);
	}

	/** Recent rejections, newest last. */
	rejections(): Rejection[] {
		return [...this.recent];
	}

	/** What would happen for this target, including which layer decided it. */
	explain(container: string, target: string): Decision {
		return this.rules.decide(container, target);
	}

	/** Conflicts the phone must show: an allow at one layer that a deny elsewhere overrides. */
	conflicts(container: string): string[] {
		const set = this.rules.load();
		const notes: string[] = [];
		for (const rule of set.containers[container] ?? []) {
			if (!rule.allow) continue;
			const decision = this.rules.decide(container, rule.port ? `${rule.host}:${rule.port}` : rule.host);
			if (!decision.allowed && decision.source === "global-deny") notes.push(`${rule.host}${rule.port ? `:${rule.port}` : ""} 被全局禁止规则覆盖`);
		}
		return notes;
	}

	async start(port = 0): Promise<number> {
		const server = http.createServer((request, response) => {
			this.handleHttp(request, response);
		});
		server.on("connect", (request, socket, head) => {
			this.handleConnect(request, socket as net.Socket, head);
		});
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(port, "0.0.0.0", () => resolve());
		});
		this.server = server;
		const address = server.address();
		this.port = typeof address === "object" && address ? address.port : port;
		return this.port;
	}

	async stop(): Promise<void> {
		const server = this.server;
		this.server = undefined;
		if (!server) return;
		server.closeAllConnections?.();
		await new Promise<void>(resolve => server.close(() => resolve()));
	}

	private containerFor(address: string | undefined): string {
		const remote = (address ?? "").replace(/^::ffff:/, "");
		return this.byAddress.get(remote) ?? this.defaultContainer ?? remote;
	}

	private deny(container: string, target: string, decision: Decision, respond: (message: string) => void): void {
		const entry: Rejection = { at: new Date().toISOString(), container, target, reason: decision.reason, source: decision.source };
		this.recent.push(entry);
		if (this.recent.length > 200) this.recent.shift();
		if (this.logPath) {
			try {
				fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
				fs.appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`);
			} catch {
				// A logging failure must not turn into an allow.
			}
		}
		this.onRejection?.(entry);
		respond(`拒绝访问 ${target}：${decision.reason}`);
	}

	private handleHttp(request: http.IncomingMessage, response: http.ServerResponse): void {
		const container = this.containerFor(request.socket.remoteAddress);
		let target: URL;
		try {
			target = new URL(request.url ?? "");
		} catch {
			response.writeHead(400).end("代理只接受绝对地址");
			return;
		}
		const decision = this.rules.decide(container, target.port ? `${target.hostname}:${target.port}` : target.hostname);
		if (!decision.allowed) {
			this.deny(container, target.href, decision, message => response.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end(message));
			return;
		}
		const upstream = http.request(
			{ host: target.hostname, port: Number(target.port) || 80, path: `${target.pathname}${target.search}`, method: request.method, headers: request.headers },
			reply => {
				response.writeHead(reply.statusCode ?? 502, reply.headers);
				reply.pipe(response);
			},
		);
		upstream.on("error", error => response.writeHead(502).end(`上游不可达：${error.message}`));
		request.pipe(upstream);
	}

	private handleConnect(request: http.IncomingMessage, socket: net.Socket, head: Buffer): void {
		// Hold the client until the upstream tunnel exists; otherwise handshake bytes are consumed and lost.
		socket.pause();
		const container = this.containerFor(socket.remoteAddress);
		const target = request.url ?? "";
		const [host, portText] = target.startsWith("[") ? splitV6(target) : target.split(":");
		const port = Number(portText ?? 443) || 443;
		const decision = this.rules.decide(container, `${host}:${port}`);
		if (!decision.allowed) {
			this.deny(container, `${host}:${port}`, decision, message => {
				socket.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain; charset=utf-8\r\n\r\n${message}`);
			});
			return;
		}
		const upstream = net.connect(port, host!, () => {
			socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
			if (head.length) upstream.write(head);
			// The TLS handshake names its host in SNI; a mismatch means the tunnel asked for one host and used another.
			let inspected = false;
			socket.on("data", chunk => {
				if (!inspected) {
					inspected = true;
					const sni = parseClientHelloSni(chunk);
					if (sni && sni !== host) {
						this.deny(container, `${host}:${port}`, { allowed: false, reason: `TLS 域名与目标不一致：${sni}`, source: "no-match" }, message => {
							upstream.destroy();
							socket.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain; charset=utf-8\r\n\r\n${message}`);
						});
						return;
					}
				}
				upstream.write(chunk);
			});
			upstream.on("data", chunk => socket.write(chunk));
			upstream.on("end", () => socket.end());
			upstream.on("error", () => socket.destroy());
			socket.on("error", () => upstream.destroy());
			socket.on("close", () => upstream.destroy());
			socket.resume();
		});
		upstream.on("error", error => {
			if (!socket.destroyed) socket.end(`HTTP/1.1 502 Bad Gateway\r\n\r\n上游不可达：${error.message}`);
		});
	}
}

function splitV6(target: string): [string, string?] {
	const close = target.indexOf("]");
	if (close < 0) return [target];
	const host = target.slice(1, close);
	const rest = target.slice(close + 1).replace(/^:/, "");
	return rest ? [host, rest] : [host];
}