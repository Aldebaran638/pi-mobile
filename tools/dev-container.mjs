// Build and manage the single dev container (Pi Agent + sample project) without host mounts.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = join(root, "containers", "dev");
const bundle = resolve(root, "..", "packages", "coding-agent", "dist", "bundle");

export const IMAGE = "pi-mobile-dev:1";
export const CONTAINER = "pi-mobile-dev";
export const WORKSPACE_VOLUME = "pi-mobile-dev-workspace";
export const HOME_VOLUME = "pi-mobile-dev-home";

function docker(args, options = {}) {
  return spawnSync("docker", args, { encoding: "utf8", stdio: options.inherit ? "inherit" : "pipe", ...options });
}

function requireBundle() {
  if (!existsSync(join(bundle, "cli.js")))
    throw new Error(`找不到 Pi 构建产物 ${bundle}，请先在仓库根运行 npm run build`);
}

/** Build the image from the local Pi bundle; the build context is a temp copy with no host paths. */
export function build() {
  requireBundle();
  const context = mkdtempSync(join(tmpdir(), "pi-dev-build-"));
  try {
    for (const entry of ["Dockerfile", "pi", "pi-config", "example-app", "entrypoint.sh"])
      cpSync(join(source, entry), join(context, entry), { recursive: true });
    cpSync(bundle, join(context, "bundle"), { recursive: true });
    const result = docker(["build", "-t", IMAGE, context], { inherit: true });
    if (result.status !== 0) throw new Error("镜像构建失败");
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
  return IMAGE;
}

/** Create the container with named volumes only; never mounts host folders, credentials or the Docker socket. */
export function create() {
  const existing = docker(["inspect", "--format", "{{.Name}}", CONTAINER]);
  if (existing.status === 0) return CONTAINER;
  const result = docker([
    "create",
    "--name", CONTAINER,
    "--hostname", "pi-dev",
    "--mount", `type=volume,source=${WORKSPACE_VOLUME},target=/workspace`,
    "--mount", `type=volume,source=${HOME_VOLUME},target=/home/node/.pi`,
    IMAGE,
  ]);
  if (result.status !== 0) throw new Error(`创建容器失败：${result.stderr.trim()}`);
  return CONTAINER;
}

/** Start the container if it is stopped. */
export function start() {
  const result = docker(["start", CONTAINER]);
  if (result.status !== 0) throw new Error(`启动容器失败：${result.stderr.trim()}`);
  return status();
}

/** Stop only this dev container. */
export function stop() {
  const result = docker(["stop", CONTAINER]);
  if (result.status !== 0) throw new Error(`停止容器失败：${result.stderr.trim()}`);
  return status();
}

/** Report container existence, running state and where its data lives. */
export function status() {
  const result = docker(["inspect", "--format", "{{json .State}}", CONTAINER]);
  if (result.status !== 0) return { container: CONTAINER, exists: false, running: false };
  const state = JSON.parse(result.stdout);
  return { container: CONTAINER, exists: true, running: state.Running === true, state: state.Status };
}

/** Run one command inside the container as the dev user. */
export function run(argv) {
  const result = docker(["exec", "-i", "-w", "/workspace", CONTAINER, ...argv], { inherit: true });
  return result.status ?? 1;
}

const commands = {
  build,
  create,
  start,
  stop,
  status,
  exec: (args) => {
    const code = run(args.length ? args : ["bash"]);
    if (code !== 0) process.exitCode = code;
  },
  rm: () => {
    docker(["rm", "-f", CONTAINER]);
  },
};

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const action = commands[command];
  if (!action) {
    console.error("用法: node tools/dev-container.mjs <build|create|start|stop|status|exec|rm> [args...]");
    process.exit(1);
  }
  try {
    const value = action(args);
    if (value !== undefined) console.log(typeof value === "string" ? value : JSON.stringify(value));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
