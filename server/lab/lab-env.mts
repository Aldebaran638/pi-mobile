// Disposable lab trial environments: one container, two owned volumes, no host mounts and optional
// sidecar egress through the shared two-layer rules. Ownership is checked before anything is removed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { create, remove, start } from "../containers/containers.mts";
import { NetworkRules } from "../network/network-rules.mts";
import { verifyStart } from "./lab-start.mts";

const LAB_NAME = /^lab-[a-z0-9][a-z0-9-]{1,26}$/;
const IMAGE = "pi-mobile-dev:1";
const LAB_EXTENSION = path.resolve(import.meta.dirname, "../..", "containers/lab/extensions/lab-tools.ts");
const LAB_TRACE_EXTENSION = path.resolve(import.meta.dirname, "../..", "containers/lab/extensions/lab-trace.ts");
const GATEWAY_PORT = 3128;
const OWNER_KEY = "pi-mobile.lab.owner";
const ENV_KEY = "pi-mobile.lab.env";
const START_KEY = "pi-mobile.lab.start";

export interface LabLimits { cpus: number; memoryMb: number; pids: number }
export const DEFAULT_LAB_LIMITS: LabLimits = { cpus: 1, memoryMb: 1024, pids: 512 };

export interface LabEgress { rulesFile: string; fixtureTarget?: boolean }

export interface CreateLabEnvInput {
  labRoot: string;
  name: string;
  owner: string;
  startDirectory: string;
  limits?: Partial<LabLimits>;
  egress?: LabEgress;
}

export interface LabEnv {
  labRoot: string;
  name: string;
  owner: string;
  startDigest: string;
  container: string;
  workspaceVolume: string;
  homeVolume: string;
  network?: string;
  gateway?: string;
  startDirectory: string;
  limits: LabLimits;
  logFile?: string;
}

function docker(args: string[], input?: string, timeout = 40_000) {
  return spawnSync("docker", args, { encoding: "utf8", input, timeout });
}

function must(result: ReturnType<typeof docker>, action: string): string {
  if (result.error) throw new Error(`${action}失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${action}失败：${(result.stderr || result.stdout || "").trim()}`);
  return result.stdout ?? "";
}

function containerLabels(name: string): Record<string, string> | undefined {
  const result = docker(["inspect", "--type", "container", "--format", "{{json .Config.Labels}}", name]);
  if (result.status !== 0) return undefined;
  const parsed = JSON.parse(result.stdout.trim() || "null") as Record<string, string> | null;
  return parsed ?? {};
}

function volumeLabels(name: string): Record<string, string> | undefined {
  const result = docker(["volume", "inspect", "--format", "{{json .Labels}}", name]);
  if (result.status !== 0) return undefined;
  const parsed = JSON.parse(result.stdout.trim() || "null") as Record<string, string> | null;
  return parsed ?? {};
}

function networkLabels(name: string): Record<string, string> | undefined {
  const result = docker(["network", "inspect", "--format", "{{json .Labels}}", name]);
  if (result.status !== 0) return undefined;
  const parsed = JSON.parse(result.stdout.trim() || "null") as Record<string, string> | null;
  return parsed ?? {};
}

function owned(labels: Record<string, string> | undefined, name: string, owner: string, digest?: string) {
  if (!labels) return false;
  if (labels["pi-mobile.lab"] !== "1" || labels[ENV_KEY] !== name || labels[OWNER_KEY] !== owner) return false;
  return digest === undefined || labels[START_KEY] === digest;
}

function writeRecord(labRoot: string, env: LabEnv) {
  const dir = path.join(labRoot, "envs");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${env.name}.json`);
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify(env), { mode: 0o600 });
  fs.renameSync(temp, file);
}

function waitForGateway(name: string) {
  for (let i = 0; i < 40; i++) {
    const logs = docker(["logs", name]);
    if ((logs.stdout ?? "").includes("gateway listening")) return;
    if ((logs.stderr ?? "").includes("gateway listening")) return;
    const state = docker(["inspect", "--format", "{{.State.Running}}", name]);
    if (state.status === 0 && state.stdout.trim() === "false") throw new Error("实验网关提前退出");
    spawnSync("sleep", ["0.15"]);
  }
  throw new Error("实验网关没有就绪");
}

function waitForGuard(name: string) {
  for (let i = 0; i < 60; i++) {
    const rules = docker(["exec", "--user", "root", name, "iptables", "-S", "OUTPUT"]);
    if (rules.status === 0 && (rules.stdout ?? "").includes("REJECT")) return;
    spawnSync("sleep", ["0.15"]);
  }
  throw new Error("实验容器出口限制没有就绪");
}

function removeQuiet(args: string[]) {
  docker(args);
}

function pickLabImage(): string {
  const configured = process.env.PI_MOBILE_LAB_IMAGE;
  for (const candidate of [configured, "pi-mobile-lab:1", IMAGE].filter((item): item is string => !!item)) {
    if (docker(["image", "inspect", candidate]).status === 0) return candidate;
  }
  return IMAGE;
}

/** Keep only the lab tool extension in the container's agent config (no phone approval, nudge or plan bridge). */
export function configureLabAgent(containerName: string, options: { trace?: boolean } = {}): void {
  // The entrypoint seeds Pi config on first start; wait for it before editing the agent dir.
  for (let i = 0; i < 60; i++) {
    const ready = docker(["exec", "--user", "node", containerName, "sh", "-c", "[ -f /home/node/.pi/agent/models.json ]"]);
    if (ready.status === 0) break;
    if (i === 59) throw new Error("实验容器 Pi 配置没有就绪");
    spawnSync("sleep", ["0.15"]);
  }
  // The dev image may predate bundled extensions; Pi needs jiti to load a TypeScript extension.
  if (docker(["exec", "--user", "node", containerName, "test", "-d", "/opt/pi/node_modules/jiti"]).status !== 0) {
    const jiti = path.resolve(import.meta.dirname, "../..", "containers/dev/pi-config/jiti");
    must(docker(["exec", "--user", "root", containerName, "mkdir", "-p", "/opt/pi/node_modules"]), "准备 jiti 目录");
    must(docker(["cp", jiti, `${containerName}:/opt/pi/node_modules/jiti`]), "复制 jiti");
    must(docker(["exec", "--user", "root", containerName, "chown", "-R", "node:node", "/opt/pi/node_modules"]), "修正 jiti 归属");
  }
  must(docker(["exec", "--user", "node", containerName, "mkdir", "-p", "/home/node/.pi/agent/extensions"]), "准备扩展目录");
  must(docker(["exec", "--user", "node", containerName, "sh", "-c", "find /home/node/.pi/agent/extensions -maxdepth 1 -name 'mobile-*.ts' -delete"]), "清理手机协作扩展");
  must(docker(["cp", LAB_EXTENSION, `${containerName}:/home/node/.pi/agent/extensions/lab-tools.ts`]), "安装实验工具扩展");
  if (options.trace !== false) must(docker(["cp", LAB_TRACE_EXTENSION, `${containerName}:/home/node/.pi/agent/extensions/lab-trace.ts`]), "安装实验观察扩展");
  else docker(["exec", "--user", "node", containerName, "rm", "-f", "/home/node/.pi/agent/extensions/lab-trace.ts"]);
  must(docker(["exec", "--user", "root", containerName, "chown", "-R", "node:node", "/home/node/.pi/agent/extensions"]), "修正扩展归属");
}

/** Prepare one isolated trial container from a verified start point. Stops before touching docker on bad input. */
export function createLabEnv(input: CreateLabEnvInput): LabEnv {
  if (!LAB_NAME.test(input.name)) throw new Error("实验环境名需为 lab- 加小写字母、数字或连字符");
  if (!input.owner.trim() || input.owner.length > 128 || /[\r\n]/.test(input.owner)) throw new Error("实验归属标识不合法");
  if (!path.isAbsolute(input.labRoot)) throw new Error("实验根目录必须是绝对路径");
  const limits: LabLimits = { ...DEFAULT_LAB_LIMITS, ...input.limits };
  if (!Number.isFinite(limits.cpus) || limits.cpus <= 0 || limits.cpus > 16 || !Number.isInteger(limits.memoryMb) || limits.memoryMb < 64 || limits.memoryMb > 65536 || !Number.isInteger(limits.pids) || limits.pids < 16 || limits.pids > 4096) throw new Error("实验资源限制不合法");
  // Precheck the frozen start before creating any container, volume or gateway.
  const manifest = verifyStart(input.startDirectory);
  const containerName = input.name;
  const workspaceVolume = `${containerName}-workspace`;
  const homeVolume = `${containerName}-home`;
  const leftovers: string[] = [];
  if (containerLabels(containerName)) leftovers.push(containerName);
  if (volumeLabels(workspaceVolume)) leftovers.push(workspaceVolume);
  if (volumeLabels(homeVolume)) leftovers.push(homeVolume);
  let network: string | undefined;
  let gateway: string | undefined;
  let logFile: string | undefined;
  if (input.egress) {
    network = `${containerName}-net`;
    gateway = `${containerName}-gw`;
    if (networkLabels(network)) leftovers.push(network);
    if (containerLabels(gateway)) leftovers.push(gateway);
    if (!fs.lstatSync(input.egress.rulesFile, { throwIfNoEntry: false })?.isFile()) throw new Error("出口规则文件不存在");
    try {
      new NetworkRules(input.egress.rulesFile).load();
    } catch {
      throw new Error("出口规则文件不可读");
    }
  }
  if (leftovers.length) throw new Error(`实验环境已存在或是残留，拒绝复用：${leftovers.join("、")}`);
  fs.mkdirSync(input.labRoot, { recursive: true, mode: 0o700 });

  const created: string[] = [];
  let started = false;
  let egressDir: string | undefined;
  try {
    const labelArgs = ["--label", "pi-mobile.lab=1", "--label", `${ENV_KEY}=${containerName}`, "--label", `${OWNER_KEY}=${input.owner}`, "--label", `${START_KEY}=${manifest.digest}`];
    if (input.egress && network && gateway) {
      must(docker(["network", "create", ...labelArgs, network]), "创建实验网络");
      created.push(`network:${network}`);
      const repo = path.resolve(import.meta.dirname, "../..");
      egressDir = path.join(input.labRoot, "egress", containerName);
      fs.mkdirSync(egressDir, { recursive: true, mode: 0o700 });
      logFile = path.join(egressDir, "rejections.jsonl");
      must(docker([
        "run", "-d", "--name", gateway, "--network", network, "--network-alias", "gw",
        ...labelArgs,
        "-v", `${path.join(repo, "server/network")}:/gw:ro`,
        "-v", `${path.join(repo, "containers/dev/gateway-runner.mjs")}:/runner.mjs:ro`,
        "-v", `${input.egress.rulesFile}:/rules.json:ro`,
        "-v", `${egressDir}:/logs`,
        "-e", "RULES_FILE=/rules.json", "-e", "LOG_FILE=/logs/rejections.jsonl",
        "-e", `DEFAULT_CONTAINER=${containerName}`, "-e", `PORT=${GATEWAY_PORT}`,
        ...(input.egress.fixtureTarget ? ["-e", "FIXTURE_TARGET=1"] : []),
        "--entrypoint", "node", IMAGE, "--experimental-strip-types", "/runner.mjs",
      ]), "启动实验网关");
      created.push(`container:${gateway}`);
      waitForGateway(gateway);
    }
    for (const volume of [workspaceVolume, homeVolume]) {
      must(docker(["volume", "create", ...labelArgs, volume]), "创建实验卷");
      created.push(`volume:${volume}`);
    }
    create({
      name: containerName, image: pickLabImage(), workspace: { kind: "volume" }, managed: false,
      network: network ?? "none",
      labels: { "pi-mobile.lab": "1", [ENV_KEY]: containerName, [OWNER_KEY]: input.owner, [START_KEY]: manifest.digest },
      resources: limits,
      ...(input.egress ? { egress: { proxy: `gw:${GATEWAY_PORT}` } } : {}),
    });
    created.push(`container:${containerName}`);
    // Copy the workspace before first start so the image entrypoint does not seed the example app into it.
    must(docker(["cp", `${path.join(input.startDirectory, "workspace")}/.`, `${containerName}:/workspace`]), "复制实验起点");
    start(containerName);
    started = true;
    must(docker(["exec", "--user", "root", containerName, "chown", "-R", "node:node", "/workspace"]), "修正工作区归属");
    const skillName = manifest.skills[0]?.name;
    if (skillName) {
      must(docker(["exec", "--user", "node", containerName, "mkdir", "-p", "/home/node/.pi/agent/skills"]), "准备 Skill 目录");
      must(docker(["cp", `${path.join(input.startDirectory, "meta", "skills", skillName)}/.`, `${containerName}:/home/node/.pi/agent/skills/${skillName}`]), "复制 Skill 资源");
    }
    must(docker(["exec", "--user", "node", containerName, "mkdir", "-p", "/home/node/.pi/lab/constraints"]), "准备约束目录");
    for (const row of manifest.constraints) {
      must(docker(["cp", path.join(input.startDirectory, "meta", "constraints", row.name), `${containerName}:/home/node/.pi/lab/constraints/${row.name}`]), "复制项目约束");
    }
    // Project rules are frozen separately; put them where Pi loads project instructions from.
    const rules = manifest.constraints
      .map((row) => `<!-- ${row.name} -->\n${fs.readFileSync(path.join(input.startDirectory, "meta", "constraints", row.name), "utf8").trim()}`)
      .join("\n\n");
    must(docker(["exec", "-i", "--user", "node", containerName, "sh", "-c", "cat > /workspace/AGENTS.md"], `${rules}\n`), "写入项目约束");
    must(docker(["exec", "--user", "root", containerName, "chown", "-R", "node:node", "/home/node/.pi/agent/skills", "/home/node/.pi/lab"]), "修正配置归属");
    configureLabAgent(containerName);
    must(docker(["exec", "--user", "node", containerName, "sh", "-c", "[ -d /opt/lab-deps/node_modules ] && [ ! -e /workspace/node_modules ] && ln -s /opt/lab-deps/node_modules /workspace/node_modules || true"]), "接入离线依赖");
    // The container must only offer the intranet line, with the frozen model id and thinking level.
    const modelsRaw = must(docker(["exec", "--user", "node", containerName, "cat", "/home/node/.pi/agent/models.json"]), "读取模型配置");
    const models = JSON.parse(modelsRaw) as { providers?: Record<string, { models?: { id?: string }[] }> };
    const providers = Object.keys(models.providers ?? {});
    if (providers.length !== 1 || providers[0] !== "intranet") throw new Error("实验容器模型配置不止 intranet");
    if (!models.providers?.["intranet"]?.models?.some((model) => model.id === manifest.versions.model.id)) throw new Error("起点模型不在容器 intranet 配置中");
    const settingsRaw = must(docker(["exec", "--user", "node", containerName, "cat", "/home/node/.pi/agent/settings.json"]), "读取 Pi 设置");
    const settings = JSON.parse(settingsRaw) as Record<string, unknown>;
    settings.defaultProvider = "intranet";
    settings.defaultModel = manifest.versions.model.id;
    settings.defaultThinkingLevel = manifest.versions.model.thinking;
    const written = docker(["exec", "-i", "--user", "node", containerName, "sh", "-c", "cat > /home/node/.pi/agent/settings.json"], JSON.stringify(settings, null, 2));
    must(written, "写入冻结的模型设置");
    const auth = docker(["exec", "--user", "node", containerName, "test", "!", "-e", "/home/node/.pi/agent/auth.json"]);
    if (auth.status !== 0) throw new Error("实验容器不应携带凭据");
    // A brand-new trial must have no prior sessions and no hidden check inside the container.
    const sessions = must(docker(["exec", "--user", "node", containerName, "sh", "-c", "find /home/node/.pi -name '*.jsonl' -print"]), "检查会话残留").trim();
    if (sessions) throw new Error("实验容器出现了旧会话");
    if (input.egress) waitForGuard(containerName);
    const env: LabEnv = {
      labRoot: input.labRoot,
      name: containerName, owner: input.owner, startDigest: manifest.digest,
      container: containerName, workspaceVolume, homeVolume,
      ...(network ? { network, gateway, logFile } : {}),
      startDirectory: input.startDirectory, limits,
    };
    writeRecord(input.labRoot, env);
    return env;
  } catch (error) {
    if (started) removeQuiet(["rm", "-f", containerName]);
    for (const item of created.reverse()) {
      const [kind, value] = item.split(":") as [string, string];
      if (kind === "container") removeQuiet(["rm", "-f", value]);
      else if (kind === "network") removeQuiet(["network", "rm", value]);
      else if (kind === "volume") removeQuiet(["volume", "rm", value]);
    }
    if (egressDir) fs.rmSync(egressDir, { recursive: true, force: true });
    throw error;
  }
}

/** Remove only containers, networks and volumes that still carry this experiment's ownership labels. */
export function destroyLabEnv(env: LabEnv): { removed: string[] } {
  const { name, owner, startDigest } = env;
  const containerName = name;
  const workspaceVolume = `${name}-workspace`;
  const homeVolume = `${name}-home`;
  const network = `${name}-net`;
  const gateway = `${name}-gw`;
  const containers = [containerName, gateway].filter((item) => containerLabels(item));
  const volumes = [workspaceVolume, homeVolume].filter((item) => volumeLabels(item));
  const networks = [network].filter((item) => networkLabels(item));
  for (const item of [...containers, ...networks]) {
    const labels = item === containerName ? containerLabels(item) : item === gateway ? containerLabels(item) : networkLabels(item);
    if (!owned(labels, name, owner, item === containerName ? startDigest : undefined)) throw new Error(`不是这个实验拥有的环境，拒绝清理：${item}`);
  }
  for (const item of volumes) {
    if (!owned(volumeLabels(item), name, owner, startDigest)) throw new Error(`不是这个实验拥有的环境，拒绝清理：${item}`);
  }
  // Delete only after every existing resource passed the ownership check.
  const removed: string[] = [];
  if (containers.includes(containerName)) {
    remove(containerName);
    removed.push(containerName);
  }
  if (containers.includes(gateway)) {
    must(docker(["rm", "-f", gateway]), "删除实验网关");
    removed.push(gateway);
  }
  for (const item of networks) {
    must(docker(["network", "rm", item]), "删除实验网络");
    removed.push(item);
  }
  for (const item of volumes) {
    must(docker(["volume", "rm", item]), "删除实验卷");
    removed.push(item);
  }
  fs.rmSync(path.join(env.labRoot, "egress", env.name), { recursive: true, force: true });
  const record = path.join(env.labRoot, "envs", `${env.name}.json`);
  if (fs.existsSync(record)) fs.rmSync(record, { force: true });
  return { removed };
}
