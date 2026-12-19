// Sidecar egress gateway: runs inside a container on the same network as the dev container.
// FIXTURE_TARGET serves a fixed page for isolated verification only; it is never set in production.
import http from "node:http";
import { NetworkGateway } from "/gw/network-gateway.mts";
import { NetworkRules } from "/gw/network-rules.mts";

const rules = new NetworkRules(process.env.RULES_FILE ?? "/rules.json");
const gateway = new NetworkGateway({
	rules,
	logPath: process.env.LOG_FILE,
	defaultContainer: process.env.DEFAULT_CONTAINER,
});
const port = await gateway.start(Number(process.env.PORT ?? 3128));
console.log(`gateway listening on ${port}`);

if (process.env.FIXTURE_TARGET === "1") {
	const fs = await import("node:fs");
	let hits = 0;
	http.createServer((_request, response) => {
		hits += 1;
		// The counter lets an isolated check prove the page was fetched again instead of served from cache.
		fs.writeFileSync("/tmp/fixture-hits", String(hits));
		response.writeHead(200, { "content-type": "text/plain" }).end("target-ok");
	}).listen(8080, "0.0.0.0");
}
setInterval(() => undefined, 60_000 * 60);
