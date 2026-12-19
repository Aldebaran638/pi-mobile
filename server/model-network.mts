import { SettingsManager } from "@earendil-works/pi-coding-agent";
import {
	applyHttpProxySettings,
	configureHttpDispatcher,
} from "@earendil-works/pi-coding-agent/core/http-dispatcher.ts";

// The SDK does not run the CLI's network bootstrap. Environment variables alone
// do not make Node's default fetch use the configured HTTP proxy.
export function configureModelNetwork(): void {
	// Undici prefers the lowercase variable and does not match CIDRs. Use literal
	// loopback entries so a local model gateway never depends on the host's proxy
	// or a preload that may target a different checkout's Undici installation.
	const exclusions = new Set((process.env.no_proxy ?? process.env.NO_PROXY ?? "").split(/[,\s]+/).filter(Boolean));
	for (const host of ["localhost", "127.0.0.1", "::1"]) exclusions.add(host);
	process.env.no_proxy = process.env.NO_PROXY = [...exclusions].join(",");
	const settings = SettingsManager.create(process.cwd());
	applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
	configureHttpDispatcher(settings.getHttpIdleTimeoutMs());
}
