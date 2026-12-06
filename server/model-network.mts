import { SettingsManager } from "@earendil-works/pi-coding-agent";
import {
	applyHttpProxySettings,
	configureHttpDispatcher,
} from "@earendil-works/pi-coding-agent/core/http-dispatcher.ts";

// The SDK does not run the CLI's network bootstrap. Environment variables alone
// do not make Node's default fetch use the configured HTTP proxy.
export function configureModelNetwork(): void {
	const settings = SettingsManager.create(process.cwd());
	applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
	configureHttpDispatcher(settings.getHttpIdleTimeoutMs());
}
