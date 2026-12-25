// Run with the source resolver, without relying on the optional private-network preload.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { configureModelNetwork } from "../server/network/model-network.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-model-network-"));
const originalEnv = { ...process.env };
const sockets = new Set<net.Socket>();
let tunnels = 0;
const upstream = http.createServer((_req, res) => res.end("model endpoint"));
const proxy = http.createServer();
for (const server of [upstream, proxy]) {
	server.on("connection", socket => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
	});
}
await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
const upstreamPort = (upstream.address() as net.AddressInfo).port;
proxy.on("connect", (_req, client, head) => {
	tunnels++;
	const remote = net.connect(upstreamPort, "127.0.0.1", () => {
		client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
		if (head.length) remote.write(head);
		client.pipe(remote).pipe(client);
	});
	client.on("error", () => remote.destroy());
	remote.on("error", () => client.destroy());
});
await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
try {
	for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"])
		delete process.env[key];
	process.env.PI_CODING_AGENT_DIR = scratch;
	// The managed launcher provides CIDRs. EnvHttpProxyAgent does not interpret them.
	process.env.NO_PROXY = "127.0.0.1,localhost";
	process.env.no_proxy = "localhost,127.0.0.0/8,192.168.0.0/16,::1,existing.example";
	fs.writeFileSync(path.join(scratch, "settings.json"), JSON.stringify({
		httpProxy: `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}`,
		httpIdleTimeoutMs: 30000,
	}));
	fs.writeFileSync(path.join(scratch, "models.json"), JSON.stringify({
		providers: {
			intranet: { baseUrl: "http://10.252.221.218:18006/v1", models: [] },
			public: { baseUrl: "https://api.example.com/v1", models: [] },
		},
	}));
	configureModelNetwork();
	// Reserved public address is handled exclusively by our local fake proxy.
	const external = await fetch("http://203.0.113.1/model", { signal: AbortSignal.timeout(5000) });
	assert.equal(await external.text(), "model endpoint");
	assert.equal(tunnels, 1, "settings proxy must be applied to external requests");
	const local = await fetch(`http://127.0.0.1:${upstreamPort}/model`, { signal: AbortSignal.timeout(5000) });
	assert.equal(await local.text(), "model endpoint");
	assert.equal(tunnels, 1, "the numeric loopback request must not go through the proxy");
	assert.match(process.env.no_proxy ?? "", /\bexisting\.example\b/);
	assert.match(process.env.no_proxy ?? "", /(?:^|,)10\.252\.221\.218(?:,|$)/, "private model host must bypass the proxy");
	assert.doesNotMatch(process.env.no_proxy ?? "", /api\.example\.com/, "public model host must keep the proxy");
	console.log("PASS: external request tunneled, private model host and numeric loopback direct, configured exclusions preserved");
} finally {
	for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
	Object.assign(process.env, originalEnv);
	for (const socket of sockets) socket.destroy();
	proxy.close();
	upstream.close();
	fs.rmSync(scratch, { recursive: true, force: true });
}
