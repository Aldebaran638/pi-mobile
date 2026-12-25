// Real-link check for the internal model. It refuses any provider that is not on a private
// address, so it can never spend quota on a subscription line by accident.
//
//   node tools/link-check.mjs                # intranet from the agent models.json
//   node tools/link-check.mjs --provider X   # another internal provider
//   node tools/link-check.mjs --quiet        # only the exit code
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const agentDir = process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi/agent");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
	const index = args.indexOf(name);
	return index >= 0 ? args[index + 1] : fallback;
};
const quiet = args.includes("--quiet");
const providerName = flag("--provider", process.env.PI_LINK_PROVIDER ?? "intranet");
const say = (...parts) => {
	if (!quiet) console.log(...parts);
};

/** Private ranges only: a public host means a paid line, and this check must never use one. */
function isPrivateHost(host) {
	if (host === "localhost" || host.endsWith(".local")) return true;
	if (net.isIPv4(host)) {
		const [a, b] = host.split(".").map(Number);
		return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
	}
	return host.startsWith("fd") || host.startsWith("fe80") || host === "::1";
}

function load(provider) {
	const file = path.join(agentDir, "models.json");
	if (!fs.existsSync(file)) throw new Error(`没有找到 ${file}`);
	const config = JSON.parse(fs.readFileSync(file, "utf8"));
	const entry = config.providers?.[provider];
	if (!entry) throw new Error(`models.json 里没有 provider ${provider}`);
	const model = entry.models?.[0];
	if (!model) throw new Error(`provider ${provider} 没有配置任何模型`);
	const key = typeof entry.apiKey === "string" && entry.apiKey.startsWith("$")
		? process.env[entry.apiKey.slice(1)]
		: entry.apiKey;
	if (!key) throw new Error(`provider ${provider} 没有可用的 apiKey`);
	if (!model.contextWindow) throw new Error(`模型 ${model.id} 缺少 contextWindow`);
	return { provider, baseUrl: entry.baseUrl.replace(/\/$/, ""), model: model.id, key };
}

async function timed(fn) {
	const started = performance.now();
	const value = await fn();
	return { value, ms: Math.round(performance.now() - started) };
}

const target = load(providerName);
const host = new URL(target.baseUrl).hostname;
if (!isPrivateHost(host)) {
	console.error(`拒绝：${providerName} 指向 ${host}，不是内网地址。这条检查不碰付费线路。`);
	process.exit(2);
}
say(`provider ${target.provider} · ${target.baseUrl} · model ${target.model}`);

const tcp = await timed(() => new Promise((resolve, reject) => {
	const socket = net.createConnection({ host, port: Number(new URL(target.baseUrl).port || 80) });
	socket.setTimeout(5000);
	socket.once("connect", () => { socket.destroy(); resolve(true); });
	socket.once("timeout", () => { socket.destroy(); reject(new Error("连接超时")); });
	socket.once("error", reject);
})).catch((error) => ({ error }));
if (tcp.error) {
	say(`端口不通：${tcp.error.message}`);
	process.exit(1);
}
say(`端口通：${tcp.ms}ms`);

const models = await timed(async () => {
	const response = await fetch(`${target.baseUrl}/models`, { headers: { Authorization: `Bearer ${target.key}` } });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.json();
}).catch((error) => ({ error }));
if (models.error) {
	say(`/models 失败：${models.error.message}（网关在，后端多半没就绪）`);
	process.exit(1);
}
say(`/models 通：${models.ms}ms · ${(models.value.data ?? []).length} 个模型`);

const chat = await timed(async () => {
	const response = await fetch(`${target.baseUrl}/chat/completions`, {
		method: "POST",
		headers: { Authorization: `Bearer ${target.key}`, "Content-Type": "application/json" },
		body: JSON.stringify({
			model: target.model,
			messages: [{ role: "user", content: "只回复 ok" }],
			max_tokens: 64,
			stream: false,
		}),
	});
	const text = await response.text();
	if (!response.ok) throw new Error(`HTTP ${response.status} ${text.slice(0, 200)}`);
	return JSON.parse(text);
}).catch((error) => ({ error }));
if (chat.error) {
	say(`对话失败：${chat.error.message}`);
	process.exit(1);
}

const usage = chat.value.usage ?? {};
const reasoning = usage.completion_tokens_details?.reasoning_tokens;
const reply = (chat.value.choices?.[0]?.message?.content ?? "").trim();
// 带思考的模型可能把预算全用在推理上，回复为空但请求是成功的；有 reasoning_tokens 就算通。
if (!reply && !reasoning) {
	say(`对话返回空回复：finish=${chat.value.choices?.[0]?.finish_reason} tokens=${usage.total_tokens ?? "未知"}`);
	process.exit(1);
}
say(`对话通：${chat.ms}ms · tokens ${usage.total_tokens ?? "未知"}${reasoning ? ` · 其中思考 ${reasoning}` : ""} · 回复 ${JSON.stringify(reply.slice(0, 20))}`);
say("PASS 内网链路可用");