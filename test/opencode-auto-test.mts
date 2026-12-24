// OpenCode 30 秒自动刷新：绕开手动冷却，502 等瞬时错误继续下一轮，429/403/登录失效立即停。
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { readQuotaView, refreshOpenCodeQuota, refreshOpenCodeQuotaAuto } from "../server/usage/quota-observe.mts";
import { startOpenCodeAutoRefresh } from "../server/usage/opencode-auto.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-open-auto-"));
const quotaFile = path.join(root, "observations.json");
const usageFile = path.join(root, "usage.jsonl");
process.env.PI_MOBILE_QUOTA_FILE = quotaFile;
process.env.PI_MOBILE_USAGE_FILE = usageFile;
process.env.XDG_DATA_HOME = path.join(root, "xdg");
process.env.PI_MOBILE_QUOTA_COOLDOWN_MS = "60000";
process.env.PI_MOBILE_QUOTA_BACKOFF_MS = "60000";

let mode = "ok";
let upstreamCalls = 0;
const T0 = Date.UTC(2026, 11, 23, 6, 0, 0);
const upstream = http.createServer((req, res) => {
  if (req.url === "/api/go/status") upstreamCalls++;
  if (mode === "429") { res.writeHead(429).end("rate limited"); return; }
  if (mode === "500") { res.writeHead(500).end("upstream down"); return; }
  if (mode === "401") { res.writeHead(401).end("expired"); return; }
  if (req.url === "/api/go/status") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
      product: "go", resumability: "renewing", termEndsAt: "2027-01-23T05:21:36.000Z", cancelAtPeriodEnd: false,
      access: { meters: {
        fiveHour: { startsAt: new Date(T0).toISOString(), resetsAt: new Date(T0 + 7_200_000).toISOString(), limitMicroCents: "1200000000", usedMicroCents: "300000000" },
        week: { startsAt: null, resetsAt: new Date(T0 + 72 * 3_600_000).toISOString(), limitMicroCents: "3000000000", usedMicroCents: "0" },
        month: { startsAt: null, resetsAt: null, limitMicroCents: "6000000000", usedMicroCents: "1500000000" },
      } },
    }));
    return;
  }
  if (req.url === "/api/activity/go") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ startsAt: null, daily: [] }));
    return;
  }
  res.writeHead(404).end();
});
await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamPort = (upstream.address() as { port: number }).port;
const credentialDir = path.join(root, "xdg", "opencode-console");
fs.mkdirSync(credentialDir, { recursive: true });
const credentialFile = path.join(credentialDir, "credential.json");
const writeCredential = (access = "auto-secret") => {
  fs.writeFileSync(credentialFile, JSON.stringify({ server: `http://127.0.0.1:${upstreamPort}`, access, expires: Date.now() + 86_400_000 }));
  const newTime = new Date(Date.now() + 1000);
  fs.utimesSync(credentialFile, newTime, newTime);
};
writeCredential();
fs.writeFileSync(usageFile, JSON.stringify({ t: T0 - 1000, file: "f", entry: "u1", provider: "opencode-go", model: "m", purpose: "chat", status: "ok", usage: { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 } }) + "\n");

let scheduler: ReturnType<typeof startOpenCodeAutoRefresh> | undefined;
try {
  // 1. 自动同步不要求新消耗、不受手动冷却限制，两次同步各自追加样本。
  const first = await refreshOpenCodeQuotaAuto(T0);
  assert.equal(first.status, "refreshed");
  assert.equal(upstreamCalls, 1);
  let view = readQuotaView(T0);
  assert.equal(view.opencode.auto?.stopped, false);
  assert.equal(view.opencode.auto?.intervalMs, 30_000);
  assert.equal(view.opencode.sampleCount, 1);
  const second = await refreshOpenCodeQuotaAuto(T0 + 30_000);
  assert.equal(second.status, "refreshed", "30 秒后自动刷新不因冷却而跳过");
  assert.equal(upstreamCalls, 2);
  view = readQuotaView(T0 + 30_000);
  assert.equal(view.opencode.auto?.stopped, false);
  assert.equal(view.opencode.sampleCount, 2, "三次 meter 记录只是两份快照");

  // 2. 502/500 属于意外：记错但不停止，下一轮仍可成功。
  mode = "500";
  const transient = await refreshOpenCodeQuotaAuto(T0 + 60_000);
  assert.equal(transient.status, "failed");
  assert.equal(transient.reason, "transient");
  assert.equal(transient.autoStopped, undefined);
  view = readQuotaView(T0 + 60_000);
  assert.equal(view.opencode.auto?.stopped, false, "502/500 不应停止自动刷新");
  assert.equal(view.opencode.auto?.consecutiveFailures, 1);
  assert.match(view.opencode.auto?.lastError ?? "", /500/);
  mode = "ok";
  const retried = await refreshOpenCodeQuotaAuto(T0 + 90_000);
  assert.equal(retried.status, "refreshed");
  view = readQuotaView(T0 + 90_000);
  assert.equal(view.opencode.auto?.consecutiveFailures, 0);

  // 3. 429 风控立即停止；后续自动轮询不再打上游；手动同步成功可恢复自动刷新。
  mode = "429";
  const limited = await refreshOpenCodeQuotaAuto(T0 + 120_000);
  assert.equal(limited.status, "failed");
  assert.equal(limited.reason, "rate-limit");
  assert.equal(limited.autoStopped, true);
  const callsAtStop = upstreamCalls;
  view = readQuotaView(T0 + 120_000);
  assert.equal(view.opencode.auto?.stopped, true);
  assert.equal(view.opencode.auto?.reason, "rate-limit");
  assert.equal(view.channels.find(channel => channel.key === "opencode-go")?.status, "自动已停");
  const blocked = await refreshOpenCodeQuotaAuto(T0 + 150_000);
  assert.equal(blocked.status, "skipped");
  assert.equal(blocked.reason, "auto-stopped");
  assert.equal(upstreamCalls, callsAtStop, "停止后不得再请求上游");
  mode = "ok";
  const manual = await refreshOpenCodeQuota(T0 + 180_000);
  assert.equal(manual.status, "refreshed");
  view = readQuotaView(T0 + 180_000);
  assert.equal(view.opencode.auto?.stopped, false, "手动同步成功后恢复自动刷新");

  // 4. 401 登录失效也立即停止；重新写入凭据后检测到凭据变化才恢复。
  mode = "401";
  const unauthorized = await refreshOpenCodeQuotaAuto(T0 + 210_000);
  assert.equal(unauthorized.autoStopped, true);
  assert.equal(readQuotaView(T0 + 210_000).opencode.auto?.stopped, true);
  mode = "ok";
  const stillStopped = await refreshOpenCodeQuotaAuto(T0 + 240_000);
  assert.equal(stillStopped.reason, "auto-stopped");
  writeCredential("auto-secret-2");
  const recovered = await refreshOpenCodeQuotaAuto(T0 + 270_000);
  assert.equal(recovered.status, "refreshed");
  assert.equal(readQuotaView(T0 + 270_000).opencode.auto?.stopped, false);

  // 5. 定时器：正常持续轮询；遇到 429 立即停表。
  fs.rmSync(quotaFile, { force: true });
  mode = "ok";
  const before = upstreamCalls;
  scheduler = startOpenCodeAutoRefresh({ intervalMs: 25 });
  for (let i = 0; i < 100 && upstreamCalls < before + 2; i++) await sleep(10);
  assert.ok(upstreamCalls >= before + 2, `scheduler should poll repeatedly, got ${upstreamCalls - before}`);
  mode = "429";
  for (let i = 0; i < 100; i++) {
    await sleep(10);
    if (readQuotaView(Date.now()).opencode.auto?.stopped) break;
  }
  assert.equal(readQuotaView(Date.now()).opencode.auto?.stopped, true);
  await sleep(60);
  const stoppedCalls = upstreamCalls;
  await sleep(80);
  assert.equal(upstreamCalls, stoppedCalls, "429 后定时器立即停止，不再发起请求");
  scheduler.stop();
  scheduler = undefined;
  console.log("PASS OpenCode auto refresh: 30s bypass gates, transient 502 retries, 429/401 stop immediately");
} finally {
  scheduler?.stop();
  upstream.close();
  fs.rmSync(root, { recursive: true, force: true });
}
