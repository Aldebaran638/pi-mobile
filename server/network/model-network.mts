// Model requests must reach local/private gateways directly while public APIs keep the configured proxy.
import fs from "node:fs";
import path from "node:path";
import { isIP } from "node:net";
import { getAgentDir, SettingsManager } from "../agent/pi.mts";
import {
	applyHttpProxySettings,
	configureHttpDispatcher,
} from "../agent/pi.mts";

function isPrivateHost(host: string): boolean {
	const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
	if (bare === "localhost" || bare.endsWith(".localhost")) return true;
	if (bare.endsWith(".local") || bare.endsWith(".internal")) return true;
	const family = isIP(bare);
	if (family === 4) {
		const [a, b] = bare.split(".").map(Number);
		return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
	}
	if (family === 6) return bare === "::1" || bare.startsWith("fc") || bare.startsWith("fd") || /^fe[89ab]/.test(bare);
	return !bare.includes(".");
}

// Undici only understands literal NO_PROXY names, so collect private model base URLs from models.json.
function privateModelHosts(): string[] {
	const hosts = new Set<string>();
	try {
		const config = JSON.parse(fs.readFileSync(path.join(getAgentDir(), "models.json"), "utf8")) as { providers?: Record<string, { baseUrl?: unknown }> };
		for (const provider of Object.values(config.providers ?? {})) {
			if (typeof provider?.baseUrl !== "string") continue;
			try {
				const host = new URL(provider.baseUrl).hostname;
				if (host && isPrivateHost(host)) hosts.add(host.replace(/^\[|\]$/g, ""));
			} catch { /* Ignore malformed provider URLs; the catalog reload reports them. */ }
		}
	} catch { /* Missing or unreadable models.json means no extra hosts. */ }
	return [...hosts];
}

// The SDK does not run the CLI's network bootstrap. Environment variables alone
// do not make Node's default fetch use the configured HTTP proxy.
export function configureModelNetwork(): void {
	// Undici prefers the lowercase variable and does not match CIDRs. Use literal
	// loopback and private model hosts so an intranet gateway never depends on the
	// host's proxy or a preload that may target a different checkout's Undici install.
	const exclusions = new Set((process.env.no_proxy ?? process.env.NO_PROXY ?? "").split(/[,\s]+/).filter(Boolean));
	for (const host of ["localhost", "127.0.0.1", "::1", ...privateModelHosts()]) exclusions.add(host);
	process.env.no_proxy = process.env.NO_PROXY = [...exclusions].join(",");
	const settings = SettingsManager.create(process.cwd());
	applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
	configureHttpDispatcher(settings.getHttpIdleTimeoutMs());
}
