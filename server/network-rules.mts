// Two-layer host[:port] rules: global and per container. Denials always win, and nothing is allowed by default.
import fs from "node:fs";
import path from "node:path";

export interface Rule {
	host: string;
	port?: number;
	allow: boolean;
}

export interface RuleSet {
	global: Rule[];
	containers: Record<string, Rule[]>;
}

export interface Decision {
	allowed: boolean;
	reason: string;
	/** Which rule decided it: "global-deny", "container-deny", "global-allow", "container-allow" or "no-match". */
	source: "global-deny" | "container-deny" | "global-allow" | "container-allow" | "no-match";
}

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const IPV6 = /^[0-9a-f:]+$/;

/** Normalise a host for comparison: lowercase, no trailing dot, IPv6 without brackets. */
export function normalizeHost(raw: string): string {
	const trimmed = raw.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (!trimmed) throw new Error("规则缺少主机名");
	if (IPV6.test(trimmed) && trimmed.includes(":")) return trimmed;
	if (!HOST.test(trimmed)) throw new Error(`主机名不合法：${raw}`);
	return trimmed;
}

export function normalizeRule(raw: Rule): Rule {
	const host = normalizeHost(raw.host);
	if (raw.port === undefined) return { host, allow: raw.allow };
	if (!Number.isInteger(raw.port) || raw.port < 1 || raw.port > 65535) throw new Error(`端口必须是 1-65535 的整数：${raw.port}`);
	return { host, port: raw.port, allow: raw.allow };
}

function matches(rule: Rule, host: string, port?: number): boolean {
	if (rule.host !== host) return false;
	if (rule.port === undefined) return true;
	return rule.port === port;
}

/** Parse "host", "host:port" or "[v6]:port". */
export function parseTarget(raw: string): { host: string; port?: number } {
	const value = raw.trim();
	const bracketed = value.match(/^\[([^\]]+)\](?::(\d+))?$/);
	if (bracketed) {
		return { host: normalizeHost(bracketed[1]!), port: bracketed[2] ? Number(bracketed[2]) : undefined };
	}
	const parts = value.split(":");
	if (parts.length === 2) {
		const port = Number(parts[1]);
		if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`端口必须是 1-65535 的整数：${parts[1]}`);
		return { host: normalizeHost(parts[0]!), port };
	}
	if (parts.length > 2) return { host: normalizeHost(value) };
	return { host: normalizeHost(value) };
}

/**
 * Decide one connection. Denials from either layer win over every allow; an unmatched target is denied,
 * so adding an allow somewhere never widens another layer's deny.
 */
export function decide(set: RuleSet, container: string, target: string): Decision {
	const { host, port } = parseTarget(target);
	const global = set.global.map(normalizeRule);
	const own = (set.containers[container] ?? []).map(normalizeRule);
	if (global.some(rule => !rule.allow && matches(rule, host, port))) return { allowed: false, reason: "全局禁止规则命中", source: "global-deny" };
	if (own.some(rule => !rule.allow && matches(rule, host, port))) return { allowed: false, reason: "当前容器禁止规则命中", source: "container-deny" };
	if (global.some(rule => rule.allow && matches(rule, host, port))) return { allowed: true, reason: "全局允许规则命中", source: "global-allow" };
	if (own.some(rule => rule.allow && matches(rule, host, port))) return { allowed: true, reason: "当前容器允许规则命中", source: "container-allow" };
	return { allowed: false, reason: "没有任何允许规则，默认拒绝", source: "no-match" };
}

/** Validate a whole set before saving, so a broken rule never reaches the gateway. */
export function validate(set: RuleSet): RuleSet {
	if (!set || typeof set !== "object") throw new Error("规则表必须是对象");
	if (!Array.isArray(set.global)) throw new Error("global 必须是数组");
	if (!set.containers || typeof set.containers !== "object") throw new Error("containers 必须是对象");
	const global = set.global.map(normalizeRule);
	const containers: Record<string, Rule[]> = {};
	for (const [name, rules] of Object.entries(set.containers)) {
		if (!Array.isArray(rules)) throw new Error(`容器 ${name} 的规则必须是数组`);
		containers[name] = rules.map(normalizeRule);
	}
	return { global, containers };
}


/** The fetch gateway's host name inside the container network, once that gateway exists. */
export const FETCH_GATEWAY_HOST = "pi-fetch";

/** Allowed by default: the internal model line, the fetch gateway, package registries and code hosting. */
export const DEFAULT_GLOBAL_ALLOW: Rule[] = [
	{ host: FETCH_GATEWAY_HOST, allow: true },
	{ host: "10.252.221.218", port: 18006, allow: true },
	{ host: "registry.npmjs.org", allow: true },
	{ host: "registry.npmmirror.com", allow: true },
	{ host: "pypi.org", allow: true },
	{ host: "files.pythonhosted.org", allow: true },
	{ host: "github.com", allow: true },
	{ host: "codeload.github.com", allow: true },
	{ host: "raw.githubusercontent.com", allow: true },
];

/**
 * Denied by default even if a container later allows it: the host's own loopback and the Mobile port.
 * Other host ports and container-to-container traffic need no rule, because anything unmatched is denied.
 */
export const DEFAULT_GLOBAL_DENY: Rule[] = [
	{ host: "127.0.0.1", allow: false },
	{ host: "localhost", allow: false },
	{ host: "host.docker.internal", allow: false },
];

export function defaultRules(): RuleSet {
	return { global: [...DEFAULT_GLOBAL_ALLOW, ...DEFAULT_GLOBAL_DENY], containers: {} };
}

/** Rules live in one JSON file; only the controlled management path writes it. */
export class NetworkRules {
	private readonly file: string;

	constructor(file: string) {
		this.file = file;
	}

	/** A fresh install has no rules file yet, so reading it yields the defaults the gateway already enforces. */
	load(): RuleSet {
		if (!fs.existsSync(this.file)) return defaultRules();
		try {
			return validate(JSON.parse(fs.readFileSync(this.file, "utf8")) as RuleSet);
		} catch (error) {
			throw new Error(`规则文件损坏：${error instanceof Error ? error.message : String(error)}`);
		}
	}

	save(set: RuleSet): RuleSet {
		const clean = validate(set);
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		fs.writeFileSync(this.file, `${JSON.stringify(clean, null, 2)}\n`);
		return clean;
	}

	decide(container: string, target: string): Decision {
		return decide(this.load(), container, target);
	}
}