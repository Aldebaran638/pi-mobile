// Phone-facing network rules: read the state, allow or revoke one target for one container.
// The global layer stays read-only here, so a container can never be used to open a global deny.
import fs from "node:fs";
import path from "node:path";
import { decide, NetworkRules, normalizeRule, parseTarget, type Rule, type RuleSet } from "./network-rules.mts";

export interface NetworkRejection {
	at: string;
	container: string;
	target: string;
	reason: string;
	source: string;
}

export interface NetworkState {
	rules: RuleSet;
	rejections: NetworkRejection[];
	/** Targets a container allows that a global deny overrides: shown, never silently dropped. */
	conflicts: { container: string; target: string }[];
}

export interface NetworkPaths {
	rules: string;
	log: string;
}

export function defaultNetworkPaths(home = process.env.HOME ?? process.cwd()): NetworkPaths {
	const dir = path.join(home, ".pi-mobile", "network");
	return { rules: path.join(dir, "rules.json"), log: path.join(dir, "rejections.jsonl") };
}

/** Keep only the newest entries and drop anything unreadable, so one bad line cannot blank the screen. */
export function readRejections(file: string, limit = 50): NetworkRejection[] {
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch {
		return [];
	}
	const entries: NetworkRejection[] = [];
	for (const line of raw.split("\n")) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as NetworkRejection;
			if (entry && typeof entry.target === "string") entries.push(entry);
		} catch {
			// Ignore a torn line: the rest of the log is still useful.
		}
	}
	return entries.slice(-limit).reverse();
}

function conflictsOf(rules: RuleSet): { container: string; target: string }[] {
	const found: { container: string; target: string }[] = [];
	for (const [container, list] of Object.entries(rules.containers)) {
		for (const rule of list) {
			if (!rule.allow) continue;
			const target = rule.port ? `${rule.host}:${rule.port}` : rule.host;
			const decision = decide(rules, container, target);
			if (!decision.allowed && decision.source === "global-deny") found.push({ container, target });
		}
	}
	return found;
}

export function readNetworkState(paths: NetworkPaths): NetworkState {
	const rules = new NetworkRules(paths.rules).load();
	return { rules, rejections: readRejections(paths.log), conflicts: conflictsOf(rules) };
}

function sameRule(rule: Rule, target: { host: string; port?: number }): boolean {
	return rule.host === target.host && rule.port === target.port;
}

/** Allow one target for this container only. A global deny still wins, and that is reported back. */
export function allowForContainer(paths: NetworkPaths, container: string, target: string): NetworkState {
	if (!container.trim()) throw new Error("缺少容器名");
	const parsed = parseTarget(target);
	const rules = new NetworkRules(paths.rules).load();
	const own = rules.containers[container] ?? [];
	const rule = normalizeRule({ host: parsed.host, port: parsed.port, allow: true });
	const next = own.some(item => item.allow && sameRule(item, parsed)) ? own : [...own.filter(item => !(item.allow && sameRule(item, parsed))), rule];
	const saved = new NetworkRules(paths.rules).save({ global: rules.global, containers: { ...rules.containers, [container]: next } });
	return { rules: saved, rejections: readRejections(paths.log), conflicts: conflictsOf(saved) };
}

/** Revoke one container-level rule. Global rules are never touched from here. */
export function revokeForContainer(paths: NetworkPaths, container: string, target: string): NetworkState {
	const parsed = parseTarget(target);
	const rules = new NetworkRules(paths.rules).load();
	const own = rules.containers[container] ?? [];
	const next = own.filter(item => !sameRule(item, parsed));
	const saved = new NetworkRules(paths.rules).save({ global: rules.global, containers: { ...rules.containers, [container]: next } });
	return { rules: saved, rejections: readRejections(paths.log), conflicts: conflictsOf(saved) };
}