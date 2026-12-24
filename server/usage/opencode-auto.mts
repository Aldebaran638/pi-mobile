// OpenCode 额度 30 秒自动刷新：风险控制/登录失效立即停；瞬时 502/网络失败只记错并在下一轮重试。
import { openCodeAutoIntervalMs, refreshOpenCodeQuotaAuto } from "./quota-observe.mts";

export function startOpenCodeAutoRefresh(options: { intervalMs?: number } = {}) {
	const intervalMs = options.intervalMs ?? openCodeAutoIntervalMs();
	let stopped = false;
	let timer: ReturnType<typeof setInterval> | undefined;
	const tick = async () => {
		if (stopped) return;
		try {
			const result = await refreshOpenCodeQuotaAuto();
			if (result.autoStopped || result.reason === "auto-stopped") stop();
			else if (result.status === "failed") console.error(`[opencode-auto] 暂时失败，下一轮重试：${result.message}`);
		} catch (error) {
			console.error("[opencode-auto]", error instanceof Error ? error.message : String(error));
		}
	};
	const stop = () => {
		if (stopped) return;
		stopped = true;
		if (timer) clearInterval(timer);
		timer = undefined;
	};
	timer = setInterval(() => void tick(), intervalMs);
	timer.unref?.();
	return { stop, intervalMs };
}
