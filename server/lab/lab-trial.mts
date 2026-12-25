// Minimal real-trial entry for the phone: one question, two serial attempts, intranet only.
// Reading the plan never touches Docker or the model; a real batch is prepared and launched only after an
// explicit user confirmation, and measured outcomes stay separate from human review (which is never filled in).
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { labSamples, type LabConfig } from "../../frontend/src/domain/labSamples.ts";
import { extractTrialArtifacts } from "./lab-artifact.mts";
import { createBatch, readBatch, requestStopBatch, runBatch, type BatchRecord } from "./lab-batch.mts";
import { runTrustedCheck } from "./lab-check.mts";
import { labSettings } from "./lab-config.mts";
import { readReviewRecord } from "./lab-review.mts";
import { prepareStart } from "./lab-start.mts";

const SKILL_NAME = "minimalist-frontend-ui";
const REPEATS = 2;
const THINKING = "low";
const CHECKS_VERSION = "base-1";
const TOOLS = ["bash", "edit", "read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image", "lab_ask_help"];
const MAX_TRIAL_REQUESTS = 500;
const MAX_TRIAL_TOKENS = 10_000_000;
const MAX_TRIAL_MINUTES = 10;

export interface LabTrialPlan {
  sample: string;
  title: string;
  prompt: string;
  checkMode: "sample" | "generic";
  repeats: number;
  serial: true;
  model: { provider: "intranet"; id: string; thinking: string };
  skill: string;
  constraints: string[];
  image: string;
  limits: { requests: number; minutes: number; tokens: number };
  total: { attempts: number; requests: number; minutes: number; tokens: number };
}

export interface LabTrialLastRun {
  batchId: string;
  mode: "real" | "mock";
  status: BatchRecord["status"];
  measured: { started: number; delivered: number; failed: number; cancelled: number; pending: number };
  human: { rated: number; unrated: number; reviewState: "none" | "sealed" | "revealed"; judged: number; later: number; pending: number };
}

export interface LabTrialState {
  ready: boolean;
  problems: string[];
  plan: LabTrialPlan | null;
  planError?: string;
  lastRun: LabTrialLastRun | null;
}

let activeRun: string | undefined;

/** Manually stop the running trial batch: abort the active attempt, withdraw undispatched attempts, and unblock new starts. */
export function stopLabTrial(labRoot: string, batchId: string): BatchRecord {
  const batch = readBatch(labRoot, batchId);
  if (!batch.activeAttempt && !["created", "running", "paused"].includes(batch.status)) throw new Error("批次已结束，无需停止");
  requestStopBatch(labRoot, batchId);
  if (activeRun === batchId) activeRun = undefined;
  return readBatch(labRoot, batchId);
}


function repoRoot() {
  return path.resolve(import.meta.dirname, "../..");
}

function agentDir() {
  return process.env.PI_CODING_AGENT_DIR ?? path.join(homedir(), ".pi", "agent");
}

function dockerImage(name: string) {
  return spawnSync("docker", ["image", "inspect", name], { encoding: "utf8", timeout: 10_000 }).status === 0;
}

function pickImage(): { image?: string; problem?: string } {
  const configured = process.env.PI_MOBILE_LAB_IMAGE;
  for (const candidate of [configured, "pi-mobile-lab:1", "pi-mobile-dev:1"].filter((item): item is string => !!item)) {
    if (dockerImage(candidate)) return { image: candidate };
  }
  return { problem: "实验镜像不可用（pi-mobile-lab:1 未构建或 Docker 不可用）" };
}

function hostModel(): { id?: string; problem?: string } {
  const file = path.join(agentDir(), "models.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { providers?: Record<string, { models?: { id?: string; thinkingLevelMap?: Record<string, unknown> }[] }> };
    const model = parsed.providers?.["intranet"]?.models?.[0];
    if (!model?.id) return { problem: "宿主机模型配置里没有 intranet 的模型" };
    if (model.thinkingLevelMap && !(THINKING in model.thinkingLevelMap)) return { problem: `intranet 模型 ${model.id} 不支持思考档 ${THINKING}` };
    return { id: model.id };
  } catch {
    return { problem: "宿主机模型配置不可读（~/.pi/agent/models.json）" };
  }
}

function packageVersion(file: string) {
  try {
    const value = (JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown }).version;
    return typeof value === "string" && value ? value : "unknown";
  } catch {
    return "unknown";
  }
}

function skillName(file: string): string | undefined {
  if (!fs.existsSync(file)) return undefined;
  const head = fs.readFileSync(file, "utf8").split("\n").slice(0, 20).join("\n");
  return /^name:\s*(\S+)\s*$/m.exec(head)?.[1];
}

function trialPlan(config: LabConfig, modelId: string, image: string): LabTrialPlan {
  const selected = config.questions.find((row) => row.selected);
  if (!selected) throw new Error("先在编辑器里选中一道题");
  const sample = labSamples.find((row) => row.id === selected.sample)!;
  const limits = {
    requests: Math.min(config.requests, MAX_TRIAL_REQUESTS),
    minutes: Math.min(config.minutes, MAX_TRIAL_MINUTES),
    tokens: Math.min(config.tokens, MAX_TRIAL_TOKENS),
  };
  return {
    sample: selected.sample, title: sample.title, prompt: selected.prompt,
    checkMode: selected.generic ? "generic" : "sample",
    repeats: REPEATS, serial: true,
    model: { provider: "intranet", id: modelId, thinking: THINKING },
    skill: SKILL_NAME, constraints: ["frontend-rules.md"], image, limits,
    total: { attempts: REPEATS, requests: limits.requests * REPEATS, minutes: limits.minutes * REPEATS, tokens: limits.tokens * REPEATS },
  };
}

function prerequisites(): string[] {
  const repo = repoRoot();
  const problems: string[] = [];
  const skillDir = path.join(agentDir(), "skills", SKILL_NAME);
  if (!fs.existsSync(path.join(skillDir, "SKILL.md"))) problems.push(`缺少 Skill：${SKILL_NAME}（个人 Skill 目录）`);
  else if (skillName(path.join(skillDir, "SKILL.md")) !== SKILL_NAME) problems.push(`Skill 名称与目录不一致：${SKILL_NAME}`);
  if (!fs.existsSync(path.join(repo, "docs", "frontend-rules.md"))) problems.push("缺少项目前端规范 docs/frontend-rules.md");
  if (!fs.existsSync(path.join(repo, "containers", "lab", "frontend-base", "package.json"))) problems.push("缺少练习起点 containers/lab/frontend-base");
  return problems;
}

function confirmedBatches(labRoot: string): BatchRecord[] {
  const dir = path.join(labRoot, "library", "batches");
  if (!fs.existsSync(dir)) return [];
  const rows: BatchRecord[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as BatchRecord;
      if (record?.userConfirmed === true && (record.mode === "real" || record.mode === "mock") && Array.isArray(record.attempts)) rows.push(record);
    } catch { /* A damaged unrelated batch must not blank the status. */ }
  }
  return rows.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}

function lastRunSummary(labRoot: string): LabTrialLastRun | null {
  const latest = confirmedBatches(labRoot)[0];
  if (!latest) return null;
  const terminal = latest.attempts.filter((attempt) => attempt.phase === "done" || attempt.phase === "failed" || attempt.phase === "cancelled");
  const review = readReviewRecord(labRoot, latest.batchId);
  const verdicts = review ? Object.values(review.evaluations).map((row) => row.choice) : [];
  return {
    batchId: latest.batchId, mode: latest.mode, status: latest.status,
    measured: {
      started: latest.attempts.filter((attempt) => !!attempt.claimedAt).length,
      delivered: latest.attempts.filter((attempt) => attempt.phase === "done").length,
      failed: latest.attempts.filter((attempt) => attempt.phase === "failed").length,
      cancelled: latest.attempts.filter((attempt) => attempt.phase === "cancelled").length,
      pending: latest.attempts.filter((attempt) => !terminal.includes(attempt)).length,
    },
    human: {
      rated: terminal.filter((attempt) => attempt.rating.state === "rated").length,
      unrated: terminal.filter((attempt) => attempt.rating.state !== "rated").length,
      reviewState: review ? review.state : "none",
      judged: verdicts.filter((choice) => choice === "usable" || choice === "needs-work").length,
      later: verdicts.filter((choice) => choice === "later").length,
      pending: review ? review.items.length - verdicts.length : 0,
    },
  };
}

/** Read-only plan, readiness and last real-run summary; creates no files and starts nothing. */
export function labTrialState(labRoot: string): LabTrialState {
  const problems: string[] = [];
  const image = pickImage();
  const model = hostModel();
  if (image.problem) problems.push(image.problem);
  if (model.problem) problems.push(model.problem);
  problems.push(...prerequisites());
  let plan: LabTrialPlan | null = null;
  let planError: string | undefined;
  try {
    const settings = labSettings({ kind: "read" });
    if (settings.code !== 200) throw new Error("实验配置不可读");
    if (!model.id || !image.image) throw new Error("宿主机模型或实验镜像未就绪");
    plan = trialPlan(settings.body as LabConfig, model.id, image.image);
  } catch (error) {
    planError = error instanceof Error ? error.message : String(error);
  }
  if (activeRun) problems.push(`已有真实试跑在进行（${activeRun}），等它结束再开新批次`);
  return { ready: problems.length === 0 && !!plan, problems, plan, ...(planError ? { planError } : {}), lastRun: lastRunSummary(labRoot) };
}

/** Start the minimal real batch: refuses without explicit confirmation, before touching files or Docker. */
export function labTrialStart(labRoot: string, body: Record<string, unknown>): { code: number; body: unknown } {
  if (body.confirm !== true) {
    return { code: 409, body: { error: "真实运行需要你明确确认；未确认不会发起任何模型请求" } };
  }
  const state = labTrialState(labRoot);
  if (!state.plan) return { code: 409, body: { error: state.planError ?? "试跑设置未就绪", problems: state.problems } };
  if (state.problems.length || activeRun) {
    return { code: 409, body: { error: `试跑环境未就绪：${state.problems.join("；")}`, problems: state.problems } };
  }
  const plan = state.plan;
  const repo = repoRoot();
  const batchId = `real-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
  const versions = {
    image: plan.image, pi: packageVersion(path.join(repo, "..", "packages", "coding-agent", "package.json")),
    mobile: spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8", timeout: 5000 }).stdout?.trim() || "unknown",
    model: { provider: "intranet" as const, id: plan.model.id, thinking: plan.model.thinking, params: {} },
    tools: TOOLS, checks: CHECKS_VERSION,
  };
  try {
    const start = prepareStart({
      root: labRoot, destination: path.join(labRoot, "library", "starts", batchId),
      baseDir: path.join(repo, "containers", "lab", "frontend-base"),
      question: { sample: plan.sample, prompt: plan.prompt, generic: plan.checkMode === "generic" },
      constraints: [{ name: "frontend-rules.md", file: path.join(repo, "docs", "frontend-rules.md") }],
      skill: { name: SKILL_NAME, dir: path.join(agentDir(), "skills", SKILL_NAME) },
      versions,
    });
    // Mock mode only exists for isolated development behind the same explicit flag lab-run requires.
    const mock = process.env.PI_MOBILE_LAB_MOCK === "1";
    createBatch({
      labRoot, batchId, owner: "phone", mode: mock ? "mock" : "real",
      ...(mock ? { mockScenario: "read" as const } : {}),
      userConfirmed: true,
      limits: { maxRequests: plan.limits.requests, maxTokens: plan.limits.tokens, timeoutMs: plan.limits.minutes * 60_000 },
      questions: [{ sample: plan.sample, repeats: plan.repeats, startDirectory: start.directory, skillName: SKILL_NAME }],
    });
    activeRun = batchId;
    void runLabTrialBatch(labRoot, batchId);
    return { code: 200, body: { started: true, batchId } };
  } catch (error) {
    return { code: 409, body: { error: error instanceof Error ? error.message : String(error) } };
  }
}

/** Run the batch serially, then extract artifacts and run the trusted check for each delivered trial. */
export async function runLabTrialBatch(labRoot: string, batchId: string): Promise<BatchRecord> {
  try {
    const batch = await runBatch(labRoot, batchId);
    for (const attempt of batch.attempts) {
      if (!attempt.trialId || attempt.phase !== "done") continue;
      try {
        extractTrialArtifacts(labRoot, attempt.trialId, { startDirectory: attempt.startDirectory });
      } catch { /* Missing artifacts stay missing; nothing is copied from another trial. */ }
      try {
        runTrustedCheck(labRoot, attempt.trialId, { sample: attempt.sample });
      } catch { /* A broken checker records unknown instead of a fake verdict. */ }
    }
    return readBatch(labRoot, batchId);
  } finally {
    if (activeRun === batchId) activeRun = undefined;
  }
}
