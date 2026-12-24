// External trusted check for a frozen trial: fresh network-isolated container, build from frozen source,
// browser interaction, visibility/overflow at 320/390/768 and screenshots. Generated code never runs on
// the host; infrastructure/browser failures are recorded as unknown, not as a failed artifact.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { create, remove, start } from "../containers/containers.mts";

export type ProbeStep =
  | { type: "fill"; selector?: string; value: string }
  | { type: "click"; selector?: string; text?: string }
  | { type: "expectText"; contains?: string[]; excludes?: string[]; containsAny?: string[] };

export const CHECK_PROBES: Record<string, ProbeStep[]> = {
  bookmarks: [
    { type: "fill", selector: "input", value: "字体" },
    { type: "expectText", contains: ["字体地图"], excludes: ["色彩手册"] },
  ],
  signup: [
    { type: "fill", selector: "input", value: "3" },
    { type: "click", selector: "button", text: "报名" },
    { type: "expectText", containsAny: ["超过", "剩余", "名额", "不能"] },
  ],
  trip: [
    { type: "fill", selector: "input", value: "渡口" },
    { type: "click", selector: "button", text: "保存" },
    { type: "expectText", contains: ["渡口"] },
  ],
};

export interface CheckShot { file: string; sha256: string; size: number }
export interface CheckLayoutWidth { visible: boolean; overflow: number; textLength?: number; title?: string; screenshot?: CheckShot }
export interface CheckResult {
  format: 1;
  trialId: string;
  checkId: string;
  sample: string;
  checkedAt: string;
  outcome: "passed" | "failed" | "unknown";
  reasons: string[];
  build: { status: "passed" | "failed" | "skipped" | "unknown"; logFile?: string; logTail?: string };
  interaction: { status: "passed" | "failed" | "skipped" | "unknown"; steps?: { type: string; ok: boolean; error?: string }[]; error?: string; screenshot?: CheckShot };
  layout: { widths: Record<string, CheckLayoutWidth> };
  pageErrors?: string[];
  checker: { image: string; network: "none"; fresh: true; containerRemoved: boolean; error?: string };
  evidenceDirectory: string;
}

function docker(args: string[], input?: string, timeout = 40_000) {
  return spawnSync("docker", args, { encoding: "utf8", input, timeout, maxBuffer: 32 * 1024 * 1024 });
}

function must(result: ReturnType<typeof docker>, action: string): string {
  if (result.error) throw new Error(`${action}失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${action}失败：${(result.stderr || result.stdout || "").trim().slice(-500)}`);
  return result.stdout ?? "";
}

function imageExists(image: string) {
  return docker(["image", "inspect", image]).status === 0;
}

function pickImage(override?: string) {
  if (override) return override;
  if (process.env.PI_MOBILE_LAB_IMAGE) return process.env.PI_MOBILE_LAB_IMAGE;
  return imageExists("pi-mobile-lab:1") ? "pi-mobile-lab:1" : "pi-mobile-dev:1";
}

function fileShot(checkDir: string, file: string): CheckShot | undefined {
  const full = path.join(checkDir, file);
  if (!fs.existsSync(full)) return undefined;
  const data = fs.readFileSync(full);
  return { file, sha256: createHash("sha256").update(data).digest("hex"), size: data.length };
}

function tail(text: string, max = 6000) {
  return text.length > max ? text.slice(-max) : text;
}

/** Build and browser-check one frozen trial in a fresh, network-isolated container. */
export function runTrustedCheck(
  labRoot: string,
  trialId: string,
  options: { image?: string; sample?: string; probe?: ProbeStep[]; widths?: number[] } = {},
): CheckResult {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trialId)) throw new Error("试做号不合法");
  const checkId = `check-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const checkDir = path.join(labRoot, "library", "trials", trialId, "checks", checkId);
  fs.mkdirSync(checkDir, { recursive: true, mode: 0o700 });
  const image = pickImage(options.image);
  let trialRecord: { sample?: string; env?: { startDirectory?: string } } = {};
  try {
    trialRecord = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), "utf8")) as typeof trialRecord;
  } catch { /* The check still needs only the frozen directory. */ }
  const sample = options.sample ?? trialRecord.sample ?? "bookmarks";
  const widths = options.widths ?? [320, 390, 768];
  const probe = options.probe ?? CHECK_PROBES[sample] ?? [];
  const result: CheckResult = {
    format: 1, trialId, checkId, sample, checkedAt: new Date().toISOString(), outcome: "unknown", reasons: [],
    build: { status: "unknown" }, interaction: { status: "unknown" }, layout: { widths: {} },
    checker: { image, network: "none", fresh: true, containerRemoved: false }, evidenceDirectory: checkDir,
  };
  let containerName: string | undefined;
  let created = false;
  try {
    if (!imageExists(image)) {
      result.checker.error = `检查镜像不可用：${image}`;
      result.outcome = "unknown";
      result.reasons = ["checker"];
      return result;
    }
    const frozenDir = path.join(labRoot, "library", "trials", trialId, "frozen");
    if (!fs.existsSync(frozenDir)) {
      result.checker.error = "找不到冻结成果，无法执行可信检查";
      result.outcome = "unknown";
      result.reasons = ["checker"];
      return result;
    }
    containerName = `lab-chk-${randomUUID().slice(0, 10)}`;
    create({
      name: containerName, image, workspace: { kind: "volume" }, managed: false, network: "none",
      labels: { "pi-mobile.lab.check": "1" }, resources: { cpus: 1, memoryMb: 1024, pids: 512 },
    });
    created = true;
    must(docker(["cp", `${path.join(frozenDir)}/.`, `${containerName}:/workspace`]), "复制冻结源码");
    start(containerName);
    must(docker(["exec", "--user", "root", containerName, "chown", "-R", "node:node", "/workspace"]), "修正工作区归属");
    const envCheck = docker(["exec", "--user", "node", containerName, "sh", "-c", "[ -d /opt/lab-deps/node_modules ] && { [ -x /usr/bin/chromium ] || [ -x /usr/bin/chromium-browser ] || [ -x /usr/bin/google-chrome ]; }"]);
    if (envCheck.status !== 0) {
      result.checker.error = "检查器环境不完整：缺少离线构建依赖或 Chromium";
      result.outcome = "unknown";
      result.reasons = ["checker"];
      return result;
    }
    must(docker(["exec", "--user", "node", containerName, "sh", "-c", "rm -rf /workspace/dist /workspace/.lab /workspace/.check && ln -sfn /opt/lab-deps/node_modules /workspace/node_modules"]), "准备干净构建目录");
    // Build runs only inside the disposable container; generated code never executes on the host.
    const build = docker(["exec", "--user", "node", "-w", "/workspace", containerName, "sh", "-c", "npm run build"], undefined, 90_000);
    const buildLog = `${build.stdout ?? ""}${build.stderr ?? ""}`;
    fs.writeFileSync(path.join(checkDir, "build.log"), buildLog, { mode: 0o600 });
    result.build = { status: "unknown", logFile: "build.log", logTail: tail(buildLog) };
    if (build.error || build.signal || build.status === null) {
      result.checker.error = `构建执行异常：${build.error?.message ?? build.signal ?? "未知退出"}`;
      result.outcome = "unknown";
      result.reasons = ["checker"];
      return result;
    }
    const built = build.status === 0 && docker(["exec", "--user", "node", containerName, "test", "-f", "/workspace/dist/index.html"]).status === 0;
    if (!built) {
      result.build.status = "failed";
      result.interaction.status = "skipped";
      result.outcome = "failed";
      result.reasons = ["build"];
      return result;
    }
    result.build.status = "passed";
    const runner = path.resolve(import.meta.dirname, "lab-check-runner.mjs");
    must(docker(["exec", "-i", "--user", "node", containerName, "sh", "-c", "cat > /tmp/lab-check-runner.mjs"], fs.readFileSync(runner, "utf8")), "写入检查脚本");
    must(docker(["exec", "--user", "node", containerName, "mkdir", "-p", "/workspace/.check/shots"]), "准备检查目录");
    must(docker(["exec", "-i", "--user", "node", containerName, "sh", "-c", "cat > /workspace/.check/probe.json"], JSON.stringify(probe)), "写入检查动作");
    const run = docker([
      "exec", "--user", "node", "-w", "/workspace", containerName, "node", "/tmp/lab-check-runner.mjs",
      "--dist", "/workspace/dist", "--out", "/workspace/.check/result.json", "--shots", "/workspace/.check/shots",
      "--widths", widths.join(","), "--probe", "/workspace/.check/probe.json",
    ], undefined, 120_000);
    fs.writeFileSync(path.join(checkDir, "runner.log"), `${run.stdout ?? ""}${run.stderr ?? ""}`, { mode: 0o600 });
    const hasResult = run.status === 0 && docker(["exec", "--user", "node", containerName, "test", "-f", "/workspace/.check/result.json"]).status === 0;
    if (!hasResult) {
      result.checker.error = `检查器执行失败：${tail(`${run.stderr ?? ""}${run.error?.message ?? ""}`, 600)}`;
      result.outcome = "unknown";
      result.reasons = ["checker"];
      return result;
    }
    const rawDir = path.join(checkDir, "raw");
    must(docker(["cp", `${containerName}:/workspace/.check/.`, rawDir]), "取回检查结果");
    const raw = JSON.parse(fs.readFileSync(path.join(rawDir, "result.json"), "utf8")) as {
      layout?: { widths?: Record<string, { visible?: boolean; overflow?: number; textLength?: number; title?: string; screenshot?: string }> };
      interaction?: { status?: string; steps?: { type: string; ok: boolean; error?: string }[]; error?: string; screenshot?: string };
      pageErrors?: string[];
    };
    if (fs.existsSync(path.join(rawDir, "shots"))) fs.renameSync(path.join(rawDir, "shots"), path.join(checkDir, "shots"));
    fs.rmSync(path.join(rawDir, "probe.json"), { force: true });
    fs.rmSync(path.join(rawDir, "result.json"), { force: true });
    fs.rmSync(rawDir, { recursive: true, force: true });
    for (const [width, row] of Object.entries(raw.layout?.widths ?? {})) {
      const screenshot = typeof row.screenshot === "string" ? fileShot(checkDir, `shots/${row.screenshot}`) : undefined;
      result.layout.widths[width] = {
        visible: row.visible === true,
        overflow: typeof row.overflow === "number" ? row.overflow : 0,
        ...(typeof row.textLength === "number" ? { textLength: row.textLength } : {}),
        ...(typeof row.title === "string" ? { title: row.title } : {}),
        ...(screenshot ? { screenshot } : {}),
      };
    }
    const interaction = raw.interaction ?? {};
    const interactionShot = typeof interaction.screenshot === "string" ? fileShot(checkDir, `shots/${interaction.screenshot}`) : undefined;
    result.interaction = {
      status: interaction.status === "passed" ? "passed" : interaction.status === "failed" ? "failed" : "unknown",
      ...(Array.isArray(interaction.steps) ? { steps: interaction.steps } : {}),
      ...(interaction.error ? { error: interaction.error } : {}),
      ...(interactionShot ? { screenshot: interactionShot } : {}),
    };
    result.pageErrors = Array.isArray(raw.pageErrors) ? raw.pageErrors : [];
    const reasons: string[] = [];
    if (result.interaction.status !== "passed") reasons.push("interaction");
    if (Object.values(result.layout.widths).some((row) => !row.visible)) reasons.push("visibility");
    if (Object.values(result.layout.widths).some((row) => row.overflow > 0)) reasons.push("layout");
    if (result.pageErrors.length > 0 && !reasons.includes("interaction")) reasons.push("page-error");
    result.reasons = reasons;
    result.outcome = reasons.length ? "failed" : "passed";
    return result;
  } catch (error) {
    result.checker.error = error instanceof Error ? error.message : String(error);
    result.outcome = "unknown";
    result.reasons = ["checker"];
    return result;
  } finally {
    if (containerName && created) {
      try { remove(containerName, { volumes: true }); } catch { docker(["rm", "-f", containerName]); docker(["volume", "rm", `${containerName}-workspace`, `${containerName}-home`]); }
    }
    if (containerName) result.checker.containerRemoved = docker(["inspect", "--type", "container", containerName]).status !== 0;
    try { fs.writeFileSync(path.join(checkDir, "result.json"), JSON.stringify(result, null, 2), { mode: 0o600 }); } catch { /* Keep returned result even if disk failed. */ }
  }
}
