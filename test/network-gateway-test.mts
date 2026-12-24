// Gateway behaviour: HTTP and CONNECT pass only when the rules allow them, SNI must match, rejections are recorded.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { NetworkGateway, parseClientHelloSni } from "../server/network/network-gateway.mts";
import { NetworkRules, type RuleSet } from "../server/network/network-rules.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gateway-"));
const ruleFile = path.join(dir, "rules.json");
const logFile = path.join(dir, "rejections.jsonl");

/** Build the smallest ClientHello that still carries a server_name extension. */
function clientHello(host: string): Buffer {
	const name = Buffer.from(host, "latin1");
	const serverName = Buffer.alloc(5 + name.length);
	serverName.writeUInt16BE(3 + name.length, 0); // list length
	serverName[2] = 0; // host_name
	serverName.writeUInt16BE(name.length, 3);
	name.copy(serverName, 5);
	const extension = Buffer.alloc(4 + serverName.length);
	extension.writeUInt16BE(0, 0);
	extension.writeUInt16BE(serverName.length, 2);
	serverName.copy(extension, 4);
	const extensions = Buffer.alloc(2 + extension.length);
	extensions.writeUInt16BE(extension.length, 0);
	extension.copy(extensions, 2);
	const body = Buffer.concat([
		Buffer.from([0x03, 0x03]),
		Buffer.alloc(32, 7),
		Buffer.from([0]), // session id length
		Buffer.from([0x00, 0x02, 0x00, 0x2f]), // one cipher suite
		Buffer.from([0x01, 0x00]), // one compression method
		extensions,
	]);
	const handshake = Buffer.alloc(4 + body.length);
	handshake[0] = 0x01;
	handshake.writeUIntBE(body.length, 1, 3);
	body.copy(handshake, 4);
	const record = Buffer.alloc(5 + handshake.length);
	record[0] = 0x16;
	record.writeUInt16BE(0x0301, 1);
	record.writeUInt16BE(handshake.length, 3);
	handshake.copy(record, 5);
	return record;
}

let target: http.Server;
let targetPort = 0;
let echo: net.Server;
let echoPort = 0;
const gateway = new NetworkGateway({ rules: new NetworkRules(ruleFile), logPath: logFile });
let gatewayPort = 0;

try {
	assert.equal(parseClientHelloSni(clientHello("example.com")), "example.com", "SNI is read from a real ClientHello layout");
	assert.equal(parseClientHelloSni(Buffer.from("not tls")), undefined, "non-TLS input yields no SNI");

	target = http.createServer((_request, response) => response.writeHead(200, { "content-type": "text/plain" }).end("upstream-ok"));
	target.listen(0, "127.0.0.1");
	await once(target, "listening");
	targetPort = (target.address() as net.AddressInfo).port;

	echo = net.createServer(socket => socket.pipe(socket));
	echo.listen(0, "127.0.0.1");
	await once(echo, "listening");
	echoPort = (echo.address() as net.AddressInfo).port;

	const allow: RuleSet = {
		global: [
			{ host: "127.0.0.1", port: targetPort, allow: true },
			{ host: "127.0.0.1", port: echoPort, allow: true },
		],
		containers: {},
	};
	new NetworkRules(ruleFile).save(allow);
	gatewayPort = await gateway.start();
	gateway.register("dev", "127.0.0.1");

	// Allowed HTTP request is proxied.
	const ok = await new Promise<number>((resolve, reject) => {
		const request = http.request({ host: "127.0.0.1", port: gatewayPort, path: `http://127.0.0.1:${targetPort}/`, headers: { host: `127.0.0.1:${targetPort}` } }, response => {
			response.resume();
			resolve(response.statusCode ?? 0);
		});
		request.on("error", reject);
		request.end();
	});
	assert.equal(ok, 200, "an allowed HTTP target is proxied");

	// Denied HTTP request is refused and recorded.
	const denied = await new Promise<{ status: number; body: string }>((resolve, reject) => {
		const request = http.request({ host: "127.0.0.1", port: gatewayPort, path: "http://blocked.example/", headers: { host: "blocked.example" } }, response => {
			let body = "";
			response.on("data", chunk => { body += String(chunk); });
			response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
		});
		request.on("error", reject);
		request.end();
	});
	assert.equal(denied.status, 403, "an unlisted target is refused");
	assert.match(denied.body, /默认拒绝/, "the refusal explains itself");
	const logged = fs.readFileSync(logFile, "utf8").trim().split("\n").map(line => JSON.parse(line) as { target: string; source: string });
	assert.ok(logged.some(entry => entry.target.includes("blocked.example") && entry.source === "no-match"), "the rejection is recorded with its source");

	// CONNECT with a matching SNI is tunnelled; a mismatched one is cut with a readable reason.
	const readAll = (socket: net.Socket, ms = 3_000) =>
		new Promise<string>(resolve => {
			let text = "";
			const done = () => resolve(text);
			socket.on("data", chunk => {
				text += chunk.toString("latin1");
			});
			socket.setTimeout(ms, () => {
				socket.destroy();
				done();
			});
			socket.on("close", done);
			socket.on("error", done);
		});
	const tunnelled = await new Promise<{ status: number; echoed: string }>((resolve, reject) => {
		const socket = net.connect(gatewayPort, "127.0.0.1", () => {
			socket.write(`CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
		});
		socket.on("data", chunk => {
			const text = chunk.toString("latin1");
			if (text.startsWith("HTTP/1.1 200")) {
				socket.write(clientHello("127.0.0.1"));
				socket.once("data", echoed => {
					socket.end();
					resolve({ status: 200, echoed: echoed.toString("latin1") });
				});
			}
		});
		socket.on("error", reject);
	});
	assert.equal(tunnelled.status, 200, "an allowed CONNECT is established");
	assert.ok(tunnelled.echoed.length > 0, "handshake bytes flow through the tunnel");

	const mismatched = await new Promise<string>((resolve, reject) => {
		const socket = net.connect(gatewayPort, "127.0.0.1", () => {
			socket.write(`CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
		});
		socket.on("data", chunk => {
			if (chunk.toString("latin1").startsWith("HTTP/1.1 200")) socket.write(clientHello("other.example"));
		});
		const collected = readAll(socket);
		collected.then(resolve, reject);
	});
	assert.match(mismatched, /403 Forbidden/, "SNI that names another host is refused");

	const conflicts = gateway.conflicts("dev");
	assert.deepEqual(conflicts, [], "no conflict when every allow is effective");
	new NetworkRules(ruleFile).save({
		global: [{ host: "example.com", allow: false }],
		containers: { dev: [{ host: "example.com", allow: true }] },
	});
	assert.deepEqual(gateway.conflicts("dev"), ["example.com 被全局禁止规则覆盖"], "a container allow overridden by a global deny is reported");

	console.log("PASS network gateway: proxy, CONNECT, SNI check, rejection log, conflict note");
} finally {
	await Promise.race([gateway.stop(), new Promise(resolve => setTimeout(resolve, 3_000))]);
	target?.closeAllConnections?.();
	target?.close();
	echo?.close();
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);