// One isolated trial: claim an idempotent launch key, bind the frozen config digest, run a real Pi
// tool loop in a lab container, and persist the result in the isolated lab library. Real runs require
// explicit user confirmation and only use the frozen intranet line; mock runs are developer-only.
// Every provider request goes through a loopback budget gateway (retries and compaction included);
// the clock is the host's and no external answer, nudge or approval is ever provided.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { clearLiveDescriptor, liveKey, writeLiveDescriptor } from "./lab-live.mts";
import { createLabEnv, type LabEnv } from "./lab-env.mts";
import { assertLabSkillReady, labSkillCommand } from "./lab-skill.mts";
import type { StartManifest } from "./lab-start.mts";
import { collectTrialTrace, type TraceIndex } from "./lab-trace-store.mts";
import { defaultRules, NetworkRules } from "../network/network-rules.mts";

const GATEWAY_PORT = 18992;
const MOCK_PORT = 18993;
const DEFAULT_MAX_REQUESTS = 20;
const DEFAULT_MAX_TOKENS = 1_000_000;
const DEFAULT_TIMEOUT_MS = 120_000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const TRIAL_DEFAULTS = { maxRequests: DEFAULT_MAX_REQUESTS, maxTokens: DEFAULT_MAX_TOKENS, timeoutMs: DEFAULT_TIMEOUT_MS };
export type TrialStopReason = "delivered" | "timeout" | "request-limit" | "token-limit" | "unknown-usage" | "help" | "empty" | "aborted" | "stopped" | "error";
export type MockScenario = "read" | "rework" | "retry" | "unknown-usage" | "timeout" | "help" | "empty" | "slow" | "observe";

export interface StartTrialInput {
  labRoot: string;
  batchId: string;
  owner: string;
  sample: string;
  repeatIndex: number;
  startDirectory: string;
  skillName?: string;
  mode: "mock" | "real";
  mockScenario?: MockScenario;
  userConfirmed?: boolean;
  maxRequests?: number;
  maxTokens?: number;
  timeoutMs?: number;
  egressRulesFile?: string;
  /** Progress callback used by the batch runner; not part of the frozen config digest. */
  onPhase?: (phase: "running" | "freezing" | "checking") => void;
  /** Stops the current trial without touching the batch record; also not part of the config digest. */
  signal?: AbortSignal;
}

export interface TrialLimits { maxRequests: number; maxTokens: number; timeoutMs: number }
export interface TrialRequestStats { attempts: number; forwarded: number; blocked: number; blockedReasons: string[] }
export interface TrialUsage { known: boolean; totalTokens: number; overBudget: boolean; unknownAfterResponse: boolean }

export interface TrialRecord {
  id: string;
  launchKey: string;
  batchId: string;
  owner: string;
  sample: string;
  repeatIndex: number;
  mode: "mock" | "real";
  configDigest: string;
  startDigest: string;
  prompt: string;
  skillName: string;
  model: { provider: "intranet"; id: string; thinking: string };
  limits: TrialLimits;
  status: "running" | "completed" | "failed" | "waiting";
  stopReason?: TrialStopReason;
  requests: number | null;
  requestStats?: TrialRequestStats;
  usage?: TrialUsage;
  toolCalls: string[];
  finalText?: string;
  delivery?: TrialDelivery;
  error?: string;
  observedModel?: { provider: string; id: string; thinkingLevel: string };
  sessionFile?: string;
  startedAt?: string;
  runtimeReleased?: boolean;
  trace?: TraceIndex;
  env?: LabEnv;
  createdAt: string;
  finishedAt?: string;
}

export interface FrozenFile { path: string; sha256: string; size: number }
export interface TrialDelivery {
  text: string;
  at: string;
  directory: string;
  digest: string;
  totalBytes: number;
  files: FrozenFile[];
}

class LabRunError extends Error {
  readonly code: TrialStopReason;
  constructor(code: TrialStopReason, message: string) {
    super(message);
    this.code = code;
  }
}

function docker(args: string[], input?: string, timeout = 40_000) {
  return spawnSync("docker", args, { encoding: "utf8", input, timeout });
}

function must(result: ReturnType<typeof docker>, action: string): string {
  if (result.error) throw new Error(`${action}失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${action}失败：${(result.stderr || result.stdout || "").trim()}`);
  return result.stdout ?? "";
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function hash(value: unknown) {
  return createHash("sha256").update(typeof value === "string" ? value : stable(value)).digest("hex");
}

export function trialIdFor(batchId: string, owner: string, sample: string, repeatIndex: number) {
  return `trial-${hash(`${batchId}|${owner}|${sample}|${repeatIndex}`).slice(0, 16)}`;
}

export function trialConfigDigest(input: Pick<StartTrialInput, "sample" | "mode" | "maxRequests" | "maxTokens" | "timeoutMs" | "mockScenario">, manifest: StartManifest) {
  return hash({
    start: manifest.digest,
    question: manifest.question,
    sample: input.sample,
    model: manifest.versions.model,
    tools: manifest.versions.tools,
    checks: manifest.versions.checks,
    image: manifest.versions.image,
    pi: manifest.versions.pi,
    mobile: manifest.versions.mobile,
    mode: input.mode,
    mockScenario: input.mode === "mock" ? (input.mockScenario ?? "read") : null,
    skillName: (input as { skillName?: string }).skillName ?? "frontend",
    maxRequests: input.maxRequests ?? DEFAULT_MAX_REQUESTS,
    maxTokens: input.maxTokens ?? DEFAULT_MAX_TOKENS,
    timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
}

function recordPath(labRoot: string, id: string) {
  return path.join(labRoot, "library", "trials", `${id}.json`);
}

function writeRecord(labRoot: string, record: TrialRecord) {
  const dir = path.join(labRoot, "library", "trials");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${record.id}.json`);
  const temp = `${file}.tmp-${randomUUID()}`;
  fs.writeFileSync(temp, JSON.stringify(record, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}

function readRecord(labRoot: string, id: string): TrialRecord | undefined {
  const file = recordPath(labRoot, id);
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")) as TrialRecord;
}

function writeContainerFile(name: string, file: string, content: string) {
  must(docker(["exec", "-i", "--user", "node", name, "sh", "-c", `cat > ${file}`], content), "写入容器文件");
}

function waitPort(name: string, port: number, label: string) {
  for (let i = 0; i < 60; i++) {
    const probe = docker(["exec", "--user", "node", name, "node", "-e", `const s=require('net').connect(${port},'127.0.0.1');s.setTimeout(500);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',()=>process.exit(1));s.on('timeout',()=>process.exit(1))`]);
    if ((probe.stdout ?? "").includes("OPEN")) return;
    spawnSync("sleep", ["0.15"]);
  }
  throw new Error(`${label}没有就绪`);
}

/** Start the scripted provider (mock only) and the loopback budget gateway every model request passes through. */
function startProvider(name: string, mode: "mock" | "real", scenario: MockScenario, limits: TrialLimits) {
  const modelsRaw = must(docker(["exec", "--user", "node", name, "cat", "/home/node/.pi/agent/models.json"]), "读取模型配置");
  const models = JSON.parse(modelsRaw) as { providers: Record<string, { baseUrl?: string }> };
  const providers = Object.keys(models.providers);
  if (providers.length !== 1 || providers[0] !== "intranet") throw new Error("实验容器模型配置不止 intranet");
  const originalBase = models.providers["intranet"]!.baseUrl;
  if (typeof originalBase !== "string" || !/^http:\/\//.test(originalBase)) throw new Error("模型线路地址不可用");
  let targetOrigin: string;
  if (mode === "mock") {
    const mock = path.resolve(import.meta.dirname, "../..", "containers/lab/mock", `${scenario}.mjs`);
    writeContainerFile(name, "/tmp/lab-mock.mjs", fs.readFileSync(mock, "utf8"));
    must(docker(["exec", "-d", "--user", "node", name, "node", "/tmp/lab-mock.mjs", String(MOCK_PORT)]), "启动模拟服务");
    waitPort(name, MOCK_PORT, "模拟服务");
    targetOrigin = `http://127.0.0.1:${MOCK_PORT}`;
  } else {
    targetOrigin = new URL(originalBase).origin;
  }
  const proxySource = path.resolve(import.meta.dirname, "../..", "containers/lab/mock/provider-proxy.mjs");
  writeContainerFile(name, "/tmp/lab-provider.mjs", fs.readFileSync(proxySource, "utf8"));
  const rawSegment = Number(process.env.PI_LAB_TRACE_SEGMENT_BYTES ?? 65536);
  const segmentBytes = Number.isFinite(rawSegment) && rawSegment >= 256 ? Math.floor(rawSegment) : 65536;
  const rawMaxTrace = Number(process.env.PI_LAB_TRACE_MAX_BYTES ?? 2_000_000);
  const maxTraceBytes = Number.isFinite(rawMaxTrace) && rawMaxTrace >= 512 ? Math.floor(rawMaxTrace) : 2_000_000;
  must(docker([
    "exec", "-d", "--user", "node", name, "node", "/tmp/lab-provider.mjs",
    String(GATEWAY_PORT), targetOrigin, String(limits.maxRequests), String(limits.maxTokens), mode === "real" ? "1" : "0", String(segmentBytes), String(maxTraceBytes),
  ]), "启动模型预算网关");
  waitPort(name, GATEWAY_PORT, "模型预算网关");
  models.providers["intranet"]!.baseUrl = `http://127.0.0.1:${GATEWAY_PORT}/v1`;
  writeContainerFile(name, "/home/node/.pi/agent/models.json", JSON.stringify(models, null, 2));
}

interface ProviderEvent { type?: string; reason?: string; status?: number; usageKnown?: boolean; totalTokens?: number; failed?: boolean }

function readProviderStats(name: string, limits: TrialLimits): { stats: TrialRequestStats; usage: TrialUsage } {
  const raw = docker(["exec", "--user", "node", name, "cat", "/tmp/lab-provider-events.jsonl"]).stdout ?? "";
  const events: ProviderEvent[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line) as ProviderEvent); } catch { /* Ignore a partial line. */ }
  }
  const forwarded = events.filter((event) => event.type === "forward").length;
  const blockedReasons = events.filter((event) => event.type === "blocked").map((event) => String(event.reason ?? ""));
  const blocked = blockedReasons.length;
  const successful = events.filter((event) => event.type === "response" && event.failed !== true && (event.status ?? 500) < 400);
  const unknownAfterResponse = successful.some((event) => event.usageKnown === false);
  const knownResponses = successful.filter((event) => event.usageKnown === true);
  let totalTokens = 0;
  for (const event of events) if (event.type === "response" && typeof event.totalTokens === "number") totalTokens = event.totalTokens;
  const known = successful.length > 0 && unknownAfterResponse === false && knownResponses.length > 0;
  return {
    stats: { attempts: forwarded + blocked, forwarded, blocked, blockedReasons },
    usage: { known, totalTokens, overBudget: totalTokens > limits.maxTokens, unknownAfterResponse },
  };
}

interface RpcResult {
  frames: Record<string, unknown>[];
  observedModel: { provider: string; id: string; thinkingLevel: string };
  sessionFile?: string;
  deliveryText: string;
}

function messageText(message: { content?: unknown }): string {
  const content = Array.isArray(message.content) ? message.content : [];
  return content
    .filter((part): part is { type: string; text?: string } => !!part && typeof part === "object" && (part as { type?: unknown }).type === "text")
    .map((part) => part.text ?? "")
    .join("")
    .trim();
}

function stopContainerPi(name: string) {
  // Best-effort stop of any Pi RPC process left in the container before freezing files.
  docker(["exec", "--user", "node", name, "node", "-e", `const fs=require('fs');for(const p of fs.readdirSync('/proc')){if(!/^[0-9]+$/.test(p))continue;try{const args=fs.readFileSync('/proc/'+p+'/cmdline','utf8').split('\\0');const i=args.indexOf('--mode');if(i>=0&&args[i+1]==='rpc')process.kill(Number(p),'SIGTERM')}catch{}}`]);
}

function freezeWorkspace(labRoot: string, trialId: string, containerName: string): { directory: string; digest: string; totalBytes: number; files: FrozenFile[]; at: string } {
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  const destination = path.join(trialDir, "frozen");
  if (fs.existsSync(destination)) throw new Error("这次试做已冻结成果，拒绝覆盖");
  fs.mkdirSync(trialDir, { recursive: true, mode: 0o700 });
  const temp = path.join(trialDir, `frozen.tmp-${randomUUID()}`);
  const tarFile = `${temp}.tar`;
  try {
    const archive = spawnSync("docker", ["exec", "--user", "node", containerName, "tar", "-C", "/workspace", "--exclude=./node_modules", "-cf", "-", "."], { encoding: "buffer", maxBuffer: 128 * 1024 * 1024, timeout: 40_000 });
    if (archive.error) throw new Error(`冻结文件失败：${archive.error.message}`);
    if (archive.status !== 0) throw new Error(`冻结文件失败：${String(archive.stderr ?? "").trim()}`);
    fs.writeFileSync(tarFile, archive.stdout as Buffer);
    fs.mkdirSync(temp, { recursive: true, mode: 0o700 });
    const extract = spawnSync("tar", ["-xf", tarFile, "-C", temp], { encoding: "utf8", timeout: 20_000 });
    if (extract.status !== 0) throw new Error(`展开冻结文件失败：${extract.stderr.trim()}`);
    const files: FrozenFile[] = [];
    const walk = (rel = "") => {
      for (const entry of fs.readdirSync(path.join(temp, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const next = rel ? `${rel}/${entry.name}` : entry.name;
        const full = path.join(temp, next);
        const info = fs.lstatSync(full);
        if (info.isSymbolicLink()) throw new Error(`冻结快照不允许符号链接：${next}`);
        if (info.isDirectory()) { walk(next); continue; }
        if (!info.isFile()) continue;
        const data = fs.readFileSync(full);
        files.push({ path: next, sha256: createHash("sha256").update(data).digest("hex"), size: data.length });
      }
    };
    walk();
    files.sort((a, b) => a.path.localeCompare(b.path));
    const totalBytes = files.reduce((sum, row) => sum + row.size, 0);
    const digest = hash(files);
    const at = new Date().toISOString();
    fs.renameSync(temp, destination);
    fs.writeFileSync(path.join(trialDir, "frozen.json"), JSON.stringify({ format: 1, trialId, at, digest, totalBytes, files }, null, 2), { mode: 0o600 });
    return { directory: destination, digest, totalBytes, files, at };
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.rmSync(tarFile, { force: true });
    throw error;
  } finally {
    fs.rmSync(tarFile, { force: true });
  }
}

async function runPiTurn(name: string, prompt: string, deadline: number, signal?: AbortSignal): Promise<RpcResult> {
  const child = spawn("docker", ["exec", "-i", "-w", "/workspace", "--user", "node", name, "pi", "--mode", "rpc"], { stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let stderr = "";
  const frames: Record<string, unknown>[] = [];
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) { try { frames.push(JSON.parse(line) as Record<string, unknown>); } catch { /* Ignore non-JSON diagnostics. */ } }
      index = buffer.indexOf("\n");
    }
  });
  const waitFrame = (predicate: (frame: Record<string, unknown>) => boolean) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setInterval(() => {
        if (signal?.aborted) { clearInterval(timer); reject(new LabRunError("stopped", "用户停止了本次试做")); return; }
        const uiRequest = frames.find((frame) => frame.type === "extension_ui_request");
        if (uiRequest) { clearInterval(timer); reject(new LabRunError("help", "试做等待外援或审批，不计为独立完成")); return; }
        const found = frames.find(predicate);
        if (found) { clearInterval(timer); resolve(found); }
        else if (child.exitCode !== null) { clearInterval(timer); reject(new LabRunError("error", `Pi RPC 提前退出：${stderr.slice(-400)}`)); }
        else if (Date.now() > deadline) { clearInterval(timer); reject(new LabRunError("timeout", "超过独立限时，已停止试做")); }
      }, 40);
    });
  try {
    child.stdin.write(`${JSON.stringify({ type: "get_state", id: "state" })}\n`);
    const stateFrame = await waitFrame((frame) => frame.type === "response" && frame.id === "state");
    if (stateFrame.success !== true) throw new LabRunError("error", `读取会话状态失败：${JSON.stringify(stateFrame.error)}`);
    const stateData = (stateFrame.data ?? {}) as { model?: { provider?: string; id?: string }; thinkingLevel?: string; sessionFile?: string };
    child.stdin.write(`${JSON.stringify({ type: "prompt", id: "run", message: prompt })}\n`);
    const promptFrame = await waitFrame((frame) => frame.type === "response" && frame.id === "run");
    if (promptFrame.success !== true) throw new LabRunError("error", `发送试做消息失败：${JSON.stringify(promptFrame.error)}`);
    // A normal final stop is the delivery boundary; an error may be followed by Pi's own retry,
    // so wait for agent_settled before treating an error attempt as the final failure.
    const outcome = await waitFrame((frame) => {
      if (frame.type === "agent_settled") return true;
      if (frame.type !== "message_end") return false;
      const message = frame.message as { role?: string; stopReason?: string } | undefined;
      return message?.role === "assistant" && (message.stopReason === "stop" || message.stopReason === "length");
    });
    const extensionError = frames.find((frame) => frame.type === "extension_error");
    if (extensionError) throw new LabRunError("error", `扩展运行出错：${JSON.stringify(extensionError.error)}`);
    let terminal = outcome;
    if (outcome.type === "agent_settled") {
      const last = [...frames].reverse().find((frame) => {
        if (frame.type !== "message_end") return false;
        return (frame.message as { role?: string } | undefined)?.role === "assistant";
      });
      const lastMessage = last?.message as { stopReason?: string; errorMessage?: string } | undefined;
      if (outcome.aborted === true || lastMessage?.stopReason === "aborted") throw new LabRunError("aborted", "试做已中止");
      if (lastMessage?.stopReason === "length") throw new LabRunError("error", "模型输出达到长度上限，未正常完成");
      throw new LabRunError("error", lastMessage?.errorMessage ?? "模型返回错误");
    }
    const message = terminal.message as { content?: unknown; stopReason?: string; errorMessage?: string };
    if (message.stopReason === "length") throw new LabRunError("error", "模型输出达到长度上限，未正常完成");
    const hasToolCall = Array.isArray(message.content) && message.content.some((part) => part && typeof part === "object" && (part as { type?: unknown }).type === "toolCall");
    if (hasToolCall) throw new LabRunError("error", "最终答复仍包含工具调用，未形成交付");
    const deliveryText = messageText(message);
    if (!deliveryText) throw new LabRunError("empty", "试做结束但没有最终答复");
    return {
      frames,
      deliveryText,
      observedModel: {
        provider: String(stateData.model?.provider ?? ""),
        id: String(stateData.model?.id ?? ""),
        thinkingLevel: String(stateData.thinkingLevel ?? ""),
      },
      ...(stateData.sessionFile ? { sessionFile: stateData.sessionFile } : {}),
    };
  } finally {
    try { child.stdin.end(); } catch { /* Already closed. */ }
    child.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

/** Stop the trial's container and verify it is no longer running; used when a trial is stopped. */
export function releaseTrialRuntime(containerName: string): boolean {
  docker(["stop", "-t", "1", containerName], undefined, 15_000);
  let running = docker(["inspect", "--format", "{{.State.Running}}", containerName]).stdout?.trim();
  if (running !== "false") {
    docker(["kill", "-s", "KILL", containerName], undefined, 10_000);
    running = docker(["inspect", "--format", "{{.State.Running}}", containerName]).stdout?.trim();
  }
  return running === "false";
}

function snapshotWorkspaceFiles(containerName: string): Map<string, string> | undefined {
  const script = `const fs=require('fs'),crypto=require('crypto'),path=require('path');const root='/workspace';const out=[];const walk=(rel)=>{let entries;try{entries=fs.readdirSync(path.join(root,rel),{withFileTypes:true})}catch{return}for(const e of entries){if(e.name==='node_modules')continue;const next=rel?rel+'/'+e.name:e.name;const full=path.join(root,next);let info;try{info=fs.lstatSync(full)}catch{continue}if(info.isSymbolicLink())continue;if(info.isDirectory())walk(next);else if(info.isFile()){const h=crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');out.push({path:next,sha256:h})}}};walk('');process.stdout.write(JSON.stringify(out));`;
  const result = docker(["exec", "--user", "node", containerName, "node", "-e", script]);
  if (result.status !== 0) return undefined;
  try {
    const rows = JSON.parse(result.stdout || "[]") as { path: string; sha256: string }[];
    return new Map(rows.map((row) => [row.path, row.sha256]));
  } catch { return undefined; }
}

function diffWorkspace(before: Map<string, string> | undefined, after: Map<string, string> | undefined): { modified: string[]; added: string[]; deleted: string[]; unknown?: boolean } {
  if (!before || !after) return { modified: [], added: [], deleted: [], unknown: true };
  const modified: string[] = [];
  const added: string[] = [];
  const deleted: string[] = [];
  for (const [file, sha] of after) {
    if (!before.has(file)) added.push(file);
    else if (before.get(file) !== sha) modified.push(file);
  }
  for (const file of before.keys()) if (!after.has(file)) deleted.push(file);
  return { modified: modified.sort(), added: added.sort(), deleted: deleted.sort() };
}

/** Claim and run one trial. Duplicate launches with the same key/config return the stored record. */
export async function startTrial(input: StartTrialInput): Promise<{ record: TrialRecord; reused: boolean }> {
  if (!path.isAbsolute(input.labRoot)) throw new Error("实验根目录必须是绝对路径");
  if (!ID.test(input.batchId)) throw new Error("批次标识不合法");
  if (!input.owner.trim() || input.owner.length > 128 || /[\r\n]/.test(input.owner)) throw new Error("实验归属标识不合法");
  if (!Number.isInteger(input.repeatIndex) || input.repeatIndex < 0) throw new Error("重复序号必须是非负整数");
  const limits: TrialLimits = {
    maxRequests: input.maxRequests ?? DEFAULT_MAX_REQUESTS,
    maxTokens: input.maxTokens ?? DEFAULT_MAX_TOKENS,
    timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  if (!Number.isInteger(limits.maxRequests) || limits.maxRequests < 1 || limits.maxRequests > 500) throw new Error("请求上限必须在 1 到 500 之间");
  if (!Number.isInteger(limits.maxTokens) || limits.maxTokens < 1 || limits.maxTokens > 10_000_000) throw new Error("Token 上限必须在 1 到 1000 万之间");
  if (!Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 1000 || limits.timeoutMs > 600_000) throw new Error("时长上限必须在 1 秒到 10 分钟之间");
  const scenarios: MockScenario[] = ["read", "rework", "retry", "unknown-usage", "timeout", "help", "empty", "slow", "observe"];
  const mockScenario: MockScenario = input.mockScenario ?? "read";
  if (input.mockScenario !== undefined && input.mode !== "mock") throw new Error("只有模拟模式可选择演练场景");
  if (!scenarios.includes(mockScenario)) throw new Error("模拟演练场景不存在");
  if (input.mode === "mock") {
    if (process.env.PI_MOBILE_LAB_MOCK !== "1") throw new Error("模拟模式仅用于隔离开发");
  } else if (input.mode === "real") {
    if (input.userConfirmed !== true) throw new Error("真实运行需要你明确确认");
  } else {
    throw new Error("试做模式不合法");
  }
  const skillName = input.skillName ?? "frontend";
  const ready = assertLabSkillReady(input.startDirectory, skillName);
  const manifest = ready.manifest;
  if (manifest.question.sample !== input.sample) throw new Error("题目与冻结起点不一致");
  if (manifest.versions.model.provider !== "intranet") throw new Error("实验只允许内网 intranet");
  const configDigest = trialConfigDigest({ ...input, skillName }, manifest);
  const id = trialIdFor(input.batchId, input.owner, input.sample, input.repeatIndex);
  const launchKey = `${input.batchId}:${input.sample}:${input.repeatIndex}`;
  const existing = readRecord(input.labRoot, id);
  if (existing) {
    if (existing.configDigest !== configDigest) throw new Error("启动标识已绑定其他配置，拒绝重复启动");
    return { record: existing, reused: true };
  }
  const envName = `lab-${id.slice("trial-".length)}`;
  const startedAt = new Date().toISOString();
  const record: TrialRecord = {
    id, launchKey, batchId: input.batchId, owner: input.owner, sample: input.sample, repeatIndex: input.repeatIndex,
    mode: input.mode, configDigest, startDigest: manifest.digest,
    prompt: manifest.question.prompt, skillName, limits,
    model: { provider: "intranet", id: manifest.versions.model.id, thinking: manifest.versions.model.thinking },
    status: "running", requests: null, toolCalls: [], createdAt: startedAt,
  };
  writeRecord(input.labRoot, record);
  let env: LabEnv | undefined;
  let baselineFiles: Map<string, string> | undefined;
  try {
    if (input.signal?.aborted) throw new LabRunError("stopped", "用户停止了本次试做");
    if (input.mode === "real") {
      const wanted = input.egressRulesFile ?? path.join(process.env.HOME ?? process.env.USERPROFILE ?? "/tmp", ".pi-mobile", "network", "rules.json");
      const rulesFile = fs.existsSync(wanted) ? wanted : path.join(input.labRoot, "network-rules.json");
      if (!fs.existsSync(rulesFile)) new NetworkRules(rulesFile).save(defaultRules());
      env = createLabEnv({ labRoot: input.labRoot, name: envName, owner: input.owner, startDirectory: input.startDirectory, egress: { rulesFile } });
    } else {
      env = createLabEnv({ labRoot: input.labRoot, name: envName, owner: input.owner, startDirectory: input.startDirectory });
    }
    record.env = env;
    writeRecord(input.labRoot, record);
    const progressKey = liveKey(input.batchId, input.sample, input.repeatIndex);
    writeLiveDescriptor(input.labRoot, progressKey, { container: env.container, startedAt: startedAt });
    writeContainerFile(env.container, "/tmp/lab-meta.json", JSON.stringify({
      trialId: id, batchId: input.batchId, owner: input.owner, startDigest: manifest.digest,
      sample: input.sample, repeatIndex: input.repeatIndex, limits,
    }, null, 2));
    startProvider(env.container, input.mode, mockScenario, limits);
    if (input.signal?.aborted) throw new LabRunError("stopped", "用户停止了本次试做");
    baselineFiles = snapshotWorkspaceFiles(env.container);
    record.startedAt = new Date().toISOString();
    writeRecord(input.labRoot, record);
    input.onPhase?.("running");
    const deadline = Date.now() + limits.timeoutMs;
    const prompt = `${labSkillCommand(skillName)} ${manifest.question.prompt}`;
    const rpc = await runPiTurn(env.container, prompt, deadline, input.signal);
    record.observedModel = rpc.observedModel;
    if (rpc.sessionFile) record.sessionFile = rpc.sessionFile;
    if (rpc.observedModel.provider !== "intranet" || rpc.observedModel.id !== manifest.versions.model.id || rpc.observedModel.thinkingLevel !== manifest.versions.model.thinking) {
      throw new LabRunError("error", "容器实际使用的模型或思考档与冻结配置不一致");
    }
    record.toolCalls = rpc.frames
      .filter((frame) => frame.type === "tool_execution_start")
      .map((frame) => String(frame.toolName ?? ""));
    const provider = readProviderStats(env.container, limits);
    record.requestStats = provider.stats;
    record.usage = provider.usage;
    record.requests = provider.stats.forwarded;
    if (input.mode === "mock" && (mockScenario === "read" || mockScenario === "rework")) {
      const raw = must(docker(["exec", "--user", "node", env.container, "cat", "/tmp/lab-requests.jsonl"]), "读取模拟请求").trim().split("\n").filter(Boolean);
      if (!raw.some((line) => line.includes("\"role\":\"tool\""))) throw new LabRunError("error", "真实工具结果没有回到模型请求");
    }
    const fileChanges = diffWorkspace(baselineFiles, snapshotWorkspaceFiles(env.container));
    const collected = collectTrialTrace(input.labRoot, id, env.container, {
      batchId: input.batchId, owner: input.owner, startDigest: manifest.digest, sample: input.sample, repeatIndex: input.repeatIndex,
    }, { extraEvents: [
      { source: "host", type: "file_changes", ...fileChanges },
      { source: "host", type: "termination", outcome: "delivered", delivered: true, finalTextHash: hash(rpc.deliveryText), usage: provider.usage, requests: provider.stats.forwarded, blocked: provider.stats.blocked },
    ] });
    record.trace = collected.index;
    // The first normally completed final answer is the delivery boundary: stop writes, then freeze.
    input.onPhase?.("freezing");
    stopContainerPi(env.container);
    const frozen = freezeWorkspace(input.labRoot, id, env.container);
    input.onPhase?.("checking");
    record.finalText = rpc.deliveryText;
    record.delivery = { text: rpc.deliveryText, at: frozen.at, directory: frozen.directory, digest: frozen.digest, totalBytes: frozen.totalBytes, files: frozen.files };
    record.stopReason = "delivered";
    record.status = "completed";
    record.finishedAt = new Date().toISOString();
    writeRecord(input.labRoot, record);
    clearLiveDescriptor(input.labRoot, liveKey(input.batchId, input.sample, input.repeatIndex));
    return { record, reused: false };
  } catch (error) {
    let stopReason: TrialStopReason = error instanceof LabRunError ? error.code : "error";
    if (env) {
      try {
        const provider = readProviderStats(env.container, limits);
        record.requestStats = provider.stats;
        record.usage = provider.usage;
        record.requests = provider.stats.forwarded;
        if (stopReason === "error") {
          const lastBlocked = provider.stats.blockedReasons.at(-1);
          if (lastBlocked === "request-limit") stopReason = "request-limit";
          else if (lastBlocked === "token-limit") stopReason = "token-limit";
          else if (lastBlocked === "usage-unknown") stopReason = "unknown-usage";
        }
      } catch { /* The container may already be gone. */ }
      try {
        const fileChanges = diffWorkspace(baselineFiles, snapshotWorkspaceFiles(env.container));
        const outcome = stopReason;
        const collected = collectTrialTrace(input.labRoot, id, env.container, {
          batchId: input.batchId, owner: input.owner, startDigest: manifest.digest, sample: input.sample, repeatIndex: input.repeatIndex,
        }, { extraEvents: [
          { source: "host", type: "file_changes", ...fileChanges },
          { source: "host", type: "termination", outcome, delivered: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 240), usage: record.usage, requests: record.requests, blocked: record.requestStats?.blocked ?? 0 },
        ] });
        record.trace = collected.index;
      } catch { /* Observation failure must not hide the trial result. */ }
    }
    record.stopReason = stopReason;
    record.status = "failed";
    record.error = error instanceof Error ? error.message : String(error);
    if (stopReason === "stopped" && env) {
      record.runtimeReleased = releaseTrialRuntime(env.container);
      if (!record.runtimeReleased) record.error += "；无法核实容器已停止，后续试做需暂停";
    }
    record.finishedAt = new Date().toISOString();
    writeRecord(input.labRoot, record);
    clearLiveDescriptor(input.labRoot, liveKey(input.batchId, input.sample, input.repeatIndex));
    return { record, reused: false };
  }
}
