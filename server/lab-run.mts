// One isolated trial: claim an idempotent launch key, bind the frozen config digest, run a real Pi
// tool loop in a lab container, and persist the result in the isolated lab library. Real runs require
// explicit user confirmation and only use the frozen qwen-lan line; mock runs are developer-only.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createLabEnv, DEFAULT_LAB_LIMITS, type LabEnv } from "./lab-env.mts";
import { assertLabSkillReady, labSkillCommand } from "./lab-skill.mts";
import type { StartManifest } from "./lab-start.mts";
import { defaultRules, NetworkRules } from "./network-rules.mts";

const MOCK_PORT = 18992;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface StartTrialInput {
  labRoot: string;
  batchId: string;
  owner: string;
  sample: string;
  repeatIndex: number;
  startDirectory: string;
  skillName?: string;
  mode: "mock" | "real";
  userConfirmed?: boolean;
  maxRequests?: number;
  timeoutMs?: number;
  egressRulesFile?: string;
}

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
  model: { provider: "qwen-lan"; id: string; thinking: string };
  status: "running" | "completed" | "failed" | "waiting";
  requests: number | null;
  toolCalls: string[];
  finalText?: string;
  error?: string;
  observedModel?: { provider: string; id: string; thinkingLevel: string };
  sessionFile?: string;
  env?: LabEnv;
  createdAt: string;
  finishedAt?: string;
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

export function trialConfigDigest(input: Pick<StartTrialInput, "sample" | "mode" | "maxRequests" | "timeoutMs">, manifest: StartManifest) {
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
    skillName: input.skillName ?? "frontend",
    maxRequests: input.maxRequests ?? 20,
    timeoutMs: input.timeoutMs ?? 120_000,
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

const mockServer = `
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]), out = "/tmp/lab-requests.jsonl";
fs.writeFileSync(out, "");
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync(out, raw + "\\n");
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const hasTool = Array.isArray(body.messages) && body.messages.some((m) => m && m.role === "tool");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Qwen3.8-27B" };
  const send = (delta, finish = null) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\\n\\n");
  if (!hasTool) {
    send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_read_1", type: "function", function: { name: "read", arguments: "" } }] });
    send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ path: "/workspace/src/exercise/bookmarks/data.js" }) } }] });
    send({}, "tool_calls");
  } else {
    send({ role: "assistant", content: "已读取初始数据，任务完成。" });
    send({}, "stop");
  }
  res.end("data: [DONE]\\n\\n");
}).listen(port, "127.0.0.1");
`;

function writeContainerFile(name: string, file: string, content: string) {
  must(docker(["exec", "-i", "--user", "node", name, "sh", "-c", `cat > ${file}`], content), "写入容器文件");
}

function startMockProvider(name: string) {
  writeContainerFile(name, "/tmp/lab-mock.mjs", mockServer);
  const modelsRaw = must(docker(["exec", "--user", "node", name, "cat", "/home/node/.pi/agent/models.json"]), "读取模型配置");
  const models = JSON.parse(modelsRaw) as { providers: Record<string, { baseUrl?: string }> };
  const providers = Object.keys(models.providers);
  if (providers.length !== 1 || providers[0] !== "qwen-lan") throw new Error("实验容器模型配置不止 qwen-lan");
  models.providers["qwen-lan"]!.baseUrl = `http://127.0.0.1:${MOCK_PORT}/v1`;
  writeContainerFile(name, "/home/node/.pi/agent/models.json", JSON.stringify(models, null, 2));
  must(docker(["exec", "-d", "--user", "node", name, "node", "/tmp/lab-mock.mjs", String(MOCK_PORT)]), "启动模拟服务");
  for (let i = 0; i < 40; i++) {
    const probe = docker(["exec", "--user", "node", name, "node", "-e", `const s=require('net').connect(${MOCK_PORT},'127.0.0.1');s.setTimeout(500);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',()=>process.exit(1));s.on('timeout',()=>process.exit(1))`]);
    if ((probe.stdout ?? "").includes("OPEN")) return;
    spawnSync("sleep", ["0.15"]);
  }
  throw new Error("模拟服务没有就绪");
}

interface RpcResult {
  frames: Record<string, unknown>[];
  observedModel: { provider: string; id: string; thinkingLevel: string };
  sessionFile?: string;
}

async function runPiTurn(name: string, prompt: string, timeoutMs: number): Promise<RpcResult> {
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
  const waitFrame = (predicate: (frame: Record<string, unknown>) => boolean, ms: number) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const started = Date.now();
      const timer = setInterval(() => {
        const found = frames.find(predicate);
        if (found) { clearInterval(timer); resolve(found); }
        else if (child.exitCode !== null) { clearInterval(timer); reject(new Error(`Pi RPC 提前退出：${stderr.slice(-400)}`)); }
        else if (Date.now() - started > ms) { clearInterval(timer); reject(new Error("Pi RPC 超时")); }
      }, 40);
    });
  try {
    child.stdin.write(`${JSON.stringify({ type: "get_state", id: "state" })}\n`);
    const stateFrame = await waitFrame((frame) => frame.type === "response" && frame.id === "state", 20_000);
    if (stateFrame.success !== true) throw new Error(`读取会话状态失败：${JSON.stringify(stateFrame.error)}`);
    const stateData = (stateFrame.data ?? {}) as { model?: { provider?: string; id?: string }; thinkingLevel?: string; sessionFile?: string };
    child.stdin.write(`${JSON.stringify({ type: "prompt", id: "run", message: prompt })}\n`);
    const promptFrame = await waitFrame((frame) => frame.type === "response" && frame.id === "run", 20_000);
    if (promptFrame.success !== true) throw new Error(`发送试做消息失败：${JSON.stringify(promptFrame.error)}`);
    await waitFrame((frame) => frame.type === "agent_settled", timeoutMs);
    const uiRequest = frames.find((frame) => frame.type === "extension_ui_request");
    if (uiRequest) throw new Error("试做等待人工界面处理，不计为独立完成");
    const extensionError = frames.find((frame) => frame.type === "extension_error");
    if (extensionError) throw new Error(`扩展运行出错：${JSON.stringify(extensionError.error)}`);
    return {
      frames,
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

function assistantText(frames: Record<string, unknown>[]): { text: string; error?: string } {
  let text = "";
  let error: string | undefined;
  for (const frame of frames) {
    if (frame.type !== "message_end") continue;
    const message = frame.message as { role?: string; content?: unknown; stopReason?: string; errorMessage?: string } | undefined;
    if (!message || message.role !== "assistant") continue;
    if (message.stopReason === "error") {
      error = message.errorMessage ?? "模型返回错误";
      continue;
    }
    const content = Array.isArray(message.content) ? message.content : [];
    const next = content
      .filter((part): part is { type: string; text?: string } => !!part && typeof part === "object" && (part as { type?: unknown }).type === "text")
      .map((part) => part.text ?? "")
      .join("")
      .trim();
    if (next) text = next;
  }
  return { text, ...(error ? { error } : {}) };
}

/** Claim and run one trial. Duplicate launches with the same key/config return the stored record. */
export async function startTrial(input: StartTrialInput): Promise<{ record: TrialRecord; reused: boolean }> {
  if (!path.isAbsolute(input.labRoot)) throw new Error("实验根目录必须是绝对路径");
  if (!ID.test(input.batchId)) throw new Error("批次标识不合法");
  if (!input.owner.trim() || input.owner.length > 128 || /[\r\n]/.test(input.owner)) throw new Error("实验归属标识不合法");
  if (!Number.isInteger(input.repeatIndex) || input.repeatIndex < 0) throw new Error("重复序号必须是非负整数");
  if (input.maxRequests !== undefined && (!Number.isInteger(input.maxRequests) || input.maxRequests < 1 || input.maxRequests > 500)) throw new Error("请求上限必须在 1 到 500 之间");
  if (input.timeoutMs !== undefined && (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 600_000)) throw new Error("时长上限必须在 1 秒到 10 分钟之间");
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
  if (manifest.versions.model.provider !== "qwen-lan") throw new Error("实验只允许内网 qwen-lan");
  const configDigest = trialConfigDigest(input, manifest);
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
    prompt: manifest.question.prompt, skillName,
    model: { provider: "qwen-lan", id: manifest.versions.model.id, thinking: manifest.versions.model.thinking },
    status: "running", requests: null, toolCalls: [], createdAt: startedAt,
  };
  writeRecord(input.labRoot, record);
  let env: LabEnv | undefined;
  try {
    if (input.mode === "real") {
      const wanted = input.egressRulesFile ?? path.join(process.env.HOME ?? process.env.USERPROFILE ?? "/tmp", ".pi-mobile", "network", "rules.json");
      const rulesFile = fs.existsSync(wanted) ? wanted : path.join(input.labRoot, "network-rules.json");
      if (!fs.existsSync(rulesFile)) new NetworkRules(rulesFile).save(defaultRules());
      env = createLabEnv({ labRoot: input.labRoot, name: envName, owner: input.owner, startDirectory: input.startDirectory, egress: { rulesFile } });
    } else {
      env = createLabEnv({ labRoot: input.labRoot, name: envName, owner: input.owner, startDirectory: input.startDirectory });
      startMockProvider(env.container);
    }
    record.env = env;
    writeRecord(input.labRoot, record);
    const prompt = `${labSkillCommand(skillName)} ${manifest.question.prompt}`;
    const rpc = await runPiTurn(env.container, prompt, input.timeoutMs ?? 120_000);
    record.observedModel = rpc.observedModel;
    if (rpc.sessionFile) record.sessionFile = rpc.sessionFile;
    if (rpc.observedModel.provider !== "qwen-lan" || rpc.observedModel.id !== manifest.versions.model.id || rpc.observedModel.thinkingLevel !== manifest.versions.model.thinking) {
      throw new Error("容器实际使用的模型或思考档与冻结配置不一致");
    }
    record.toolCalls = rpc.frames
      .filter((frame) => frame.type === "tool_execution_start")
      .map((frame) => String(frame.toolName ?? ""));
    if (input.mode === "mock") {
      const raw = must(docker(["exec", "--user", "node", env.container, "cat", "/tmp/lab-requests.jsonl"]), "读取模拟请求").trim().split("\n").filter(Boolean);
      record.requests = raw.length;
      if (!raw.some((line) => line.includes("色彩手册"))) throw new Error("真实工具结果没有回到模型请求");
    } else {
      record.requests = rpc.frames.filter((frame) => frame.type === "message_end" && (frame.message as { role?: string } | undefined)?.role === "assistant").length;
    }
    const answer = assistantText(rpc.frames);
    if (answer.error) throw new Error(answer.error);
    if (!answer.text) throw new Error("试做结束但没有最终答复");
    record.finalText = answer.text;
    record.status = "completed";
    record.finishedAt = new Date().toISOString();
    writeRecord(input.labRoot, record);
    return { record, reused: false };
  } catch (error) {
    record.status = "failed";
    record.error = error instanceof Error ? error.message : String(error);
    record.finishedAt = new Date().toISOString();
    writeRecord(input.labRoot, record);
    throw error;
  }
}
