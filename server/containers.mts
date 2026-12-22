// Host-side lifecycle for managed dev containers: identity, workspace source, volumes and exec.
// The host owns creation and mounting; a container never sees the Docker socket or unselected paths.
import { spawnSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const MANAGED_LABEL = "pi-mobile.managed";
export const DEFAULT_IMAGE = "pi-mobile-dev:1";

const NAME = /^[a-z][a-z0-9-]{2,40}$/;
// Anything at or above a system root would hand the container the host, so those targets are refused.
const FORBIDDEN_TARGETS = new Set([
	"/",
	"/proc",
	"/sys",
	"/dev",
	"/etc",
	"/root",
	"/home",
	"/boot",
	"/usr",
	"/bin",
	"/sbin",
	"/lib",
	"/lib64",
	"/var",
	"/var/run",
	"/run",
]);

export type WorkspaceSource = { kind: "volume" } | { kind: "bind"; path: string; readOnly?: boolean };

export interface Egress {
	/** Proxy the container must use, as host:port. Everything else is rejected inside the container. */
	proxy: string;
}

export interface CreateSpec {
	name: string;
	workspace: WorkspaceSource;
	image?: string;
	/** When set, the container joins an internal network and leaves only through this proxy. */
	egress?: Egress;
	/** Attach to an existing docker network at creation instead of the default bridge. */
	network?: string;
	/** Extra container labels; managed experiments use their own owner tags instead of the dev-container list. */
	labels?: Record<string, string>;
	/** Omit pi-mobile.managed so lab trial containers do not show up as user dev containers. */
	managed?: boolean;
	/** Hard cgroup limits for a disposable lab container. */
	resources?: { cpus?: number; memoryMb?: number; pids?: number };
}

export interface ContainerInfo {
	name: string;
	image: string;
	running: boolean;
	state: string;
	workspace: { type: "volume" | "bind"; source: string; readOnly: boolean };
	homeVolume: string;
}

interface RawContainer {
	Name?: string;
	State?: { Running?: boolean; Status?: string };
	Config?: { Image?: string };
	Mounts?: { Type?: string; Name?: string; Source?: string; Destination?: string; RW?: boolean }[];
}

function docker(args: string[], input?: string) {
	const result = spawnSync("docker", args, { encoding: "utf8", input });
	if (result.error) throw new Error(`docker 不可用：${result.error.message}`);
	return result;
}

function must(result: ReturnType<typeof docker>, action: string): string {
	if (result.status !== 0) throw new Error(`${action}失败：${result.stderr.trim() || result.stdout.trim()}`);
	return result.stdout;
}

/** Container names are lowercase, dash-separated and short enough to stay readable in `docker ps`. */
export function assertName(name: string): string {
	if (!NAME.test(name)) throw new Error(`容器名需为 3-41 位小写字母、数字或连字符，并以字母开头：${name}`);
	return name;
}

/** Resolve the workspace mount, refusing anything the caller did not explicitly select. */
export function resolveWorkspace(source: WorkspaceSource): { type: "volume" | "bind"; source: string; readOnly: boolean } {
	if (source.kind === "volume") return { type: "volume", source: "", readOnly: false };
	if (!source.path) throw new Error("工作区目录必须显式给出");
	if (!path.isAbsolute(source.path)) throw new Error(`工作区目录必须是绝对路径：${source.path}`);
	let real: string;
	try {
		real = realpathSync(source.path);
	} catch {
		throw new Error(`工作区目录不存在：${source.path}`);
	}
	if (!statSync(real).isDirectory()) throw new Error(`工作区必须是目录：${real}`);
	if (FORBIDDEN_TARGETS.has(real)) throw new Error(`不能把 ${real} 挂进容器，请选择项目目录`);
	if (real === os.homedir()) throw new Error("不能把整个用户主目录挂进容器，请选择具体项目目录");
	return { type: "bind", source: real, readOnly: source.readOnly === true };
}

function toInfo(raw: RawContainer): ContainerInfo {
	const workspace = raw.Mounts?.find(mount => mount.Destination === "/workspace");
	const home = raw.Mounts?.find(mount => mount.Destination === "/home/node/.pi");
	return {
		name: (raw.Name ?? "").replace(/^\//, ""),
		image: raw.Config?.Image ?? "",
		running: raw.State?.Running === true,
		state: raw.State?.Status ?? "",
		workspace: {
			type: workspace?.Type === "bind" ? "bind" : "volume",
			// A named volume's Source is a host path; its Name is what the phone and docker volume use.
			source: workspace?.Type === "bind" ? (workspace.Source ?? "") : (workspace?.Name ?? ""),
			readOnly: workspace ? workspace.RW === false : false,
		},
		homeVolume: home?.Name ?? home?.Source ?? "",
	};
}

/** Inspect one managed container, or undefined when it does not exist. */
export function inspect(name: string): ContainerInfo | undefined {
	const result = docker(["inspect", "--format", "{{json .}}", assertName(name)]);
	if (result.status !== 0) return undefined;
	return toInfo(JSON.parse(result.stdout) as RawContainer);
}

/** Every container this host created, including stopped ones. */
export function list(): ContainerInfo[] {
	const names = must(docker(["ps", "-a", "--filter", `label=${MANAGED_LABEL}=1`, "--format", "{{.Names}}"]), "列出容器")
		.split("\n")
		.map(line => line.trim())
		.filter(Boolean);
	return names.map(name => inspect(name)).filter((info): info is ContainerInfo => !!info);
}

/** Create a container with its own home volume and an explicitly chosen workspace. */
export function create(spec: CreateSpec): ContainerInfo {
	const name = assertName(spec.name);
	const existing = inspect(name);
	if (existing) return existing;
	const image = spec.image ?? DEFAULT_IMAGE;
	const workspace = resolveWorkspace(spec.workspace);
	const workspaceMount =
		workspace.type === "volume"
			? `type=volume,source=${name}-workspace,target=/workspace`
			: `type=bind,source=${workspace.source},target=/workspace${workspace.readOnly ? ",readonly" : ""}`;
	must(
		docker([
			"create",
			"--name",
			name,
			"--hostname",
			"pi-dev",
			...(spec.managed === false ? [] : ["--label", `${MANAGED_LABEL}=1`, "--label", `pi-mobile.workspace=${workspace.type}`]),
			...(spec.network ? (() => {
				if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(spec.network)) throw new Error(`网络名不合法：${spec.network}`);
				return ["--network", spec.network];
			})() : []),
			...Object.entries(spec.labels ?? {}).flatMap(([key, value]) => {
				if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(key) || !value.trim() || /[\r\n]/.test(value) || value.length > 128) throw new Error(`容器标签不合法：${key}`);
				return ["--label", `${key}=${value}`];
			}),
			...(spec.resources ? (() => {
				const flags: string[] = [];
				const { cpus, memoryMb, pids } = spec.resources;
				if (cpus !== undefined) {
					if (!Number.isFinite(cpus) || cpus <= 0 || cpus > 16) throw new Error("CPU 限制必须在 0 到 16 之间");
					flags.push("--cpus", String(cpus));
				}
				if (memoryMb !== undefined) {
					if (!Number.isInteger(memoryMb) || memoryMb < 64 || memoryMb > 65536) throw new Error("内存限制必须在 64 到 65536 MB 之间");
					flags.push("--memory", `${memoryMb}m`);
				}
				if (pids !== undefined) {
					if (!Number.isInteger(pids) || pids < 16 || pids > 4096) throw new Error("进程数限制必须在 16 到 4096 之间");
					flags.push("--pids-limit", String(pids));
				}
				return flags;
			})() : []),
			"--mount",
			workspaceMount,
			"--mount",
			`type=volume,source=${name}-home,target=/home/node/.pi`,
			...(spec.egress
				? [
						// The guard runs as root before Pi starts, so the capability is dropped from the process tree afterwards.
						"--cap-add",
						"NET_ADMIN",
						"--env",
						`PI_EGRESS_PROXY=${spec.egress.proxy}`,
						"--env",
						`HTTP_PROXY=http://${spec.egress.proxy}`,
						"--env",
						`HTTPS_PROXY=http://${spec.egress.proxy}`,
						"--env",
						`http_proxy=http://${spec.egress.proxy}`,
						"--env",
						`https_proxy=http://${spec.egress.proxy}`,
						"--env",
						"NO_PROXY=127.0.0.1,localhost",
					]
				: []),
			image,
		]),
		"创建容器",
	);
	const created = inspect(name);
	if (!created) throw new Error(`创建后找不到容器：${name}`);
	return created;
}

export function start(name: string): ContainerInfo {
	must(docker(["start", assertName(name)]), "启动容器");
	return require_(name);
}

export function stop(name: string): ContainerInfo {
	must(docker(["stop", assertName(name)]), "停止容器");
	return require_(name);
}

/** Run a command inside the container as its default user, in /workspace. */
export function exec(name: string, argv: string[]): void {
	must(docker(["exec", "-i", "-w", "/workspace", "--user", "node", assertName(name), ...argv]), "容器内命令");
}

function require_(name: string): ContainerInfo {
	const info = inspect(name);
	if (!info) throw new Error(`容器不存在：${name}`);
	return info;
}

/** Remove the container. A bound host directory is never touched; volumes stay unless asked for. */
export function remove(name: string, options: { volumes?: boolean } = {}): void {
	const info = inspect(name);
	if (!info) return;
	must(docker(["rm", "-f", assertName(name)]), "删除容器");
	if (!options.volumes) return;
	const volumes = [`${name}-home`];
	if (info.workspace.type === "volume") volumes.push(`${name}-workspace`);
	for (const volume of volumes) docker(["volume", "rm", volume]);
}