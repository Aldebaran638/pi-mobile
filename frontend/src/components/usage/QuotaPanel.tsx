import {CodexCard} from "./CodexCard";
// 额度观测量板：只展示缓存快照与本地推演；同步按钮受冷却/无新用量/熔断约束。
import type {QuotaMeter, QuotaView} from "../../domain/quota";
import {Button} from "../common/Controls";
import {QuotaCurvePanel} from "./QuotaCurve";
import {Icon} from "../common/Icon";
import {StatusBadge} from "../common/Status";
import "./quota.css";

const money = (microCents: number) => `$${(microCents / 1e8).toFixed(2)}`;
const pct = (value: number | null) => value === null ? "未知" : `${Math.round(value)}%`;
const when = (iso: string | null | undefined) => {
	if (!iso) return "—";
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "—";
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const hours = (value: number | null) => {
	if (value === null) return "—";
	if (value <= 0) return "0h";
	if (value < 1) return `${Math.round(value * 60)}m`;
	return `${value.toFixed(1)}h`;
};
const toneOf = (risk: QuotaMeter["risk"]) => risk === "ok" ? "ok" : risk === "warn" ? "warn" : risk === "exhausted" ? "err" : "muted";

function MeterRow({meter}:{meter:QuotaMeter}){
	const percent = meter.remainingPercent;
	const burn = meter.burnMicroCentsPerHour;
	return <div className="quota-meter" aria-label={`${meter.label}额度`}>
		<div className="quota-meter-head">
			<strong>{meter.label}</strong>
			<StatusBadge tone={toneOf(meter.risk)}>{meter.riskLabel}</StatusBadge>
			{percent !== null && <span className="quota-percent">{pct(percent)}</span>}
		</div>
		<div className="quota-bar" role="img" aria-label={`${meter.label}剩余 ${percent === null ? "未知" : pct(percent)}`}>
			<i style={{width: `${percent === null ? 0 : percent}%`}}/>
		</div>
		<div className="quota-detail-grid">
			<span>{meter.remainingMicroCents === null ? "剩余未知" : `剩余 ${money(meter.remainingMicroCents)}`}</span>
			<span>{`已用 ${money(meter.usedMicroCents)} / ${money(meter.limitMicroCents)}`}</span>
			<span>{meter.startsAt ? `本期起 ${when(meter.startsAt)}` : "本期起始未知"}</span>
			<span>{meter.resetsAt ? `重置 ${when(meter.resetsAt)}` : "重置时间未知"}</span>
			<span>{meter.projected ? <StatusBadge tone="active">{`估算 +${money(meter.projectedExtraMicroCents)}`}</StatusBadge> : "官方快照"}</span>
			<span title="本期起始至今的累计平均消耗">{burn === null ? "均速待校准" : `已过 ${hours(meter.elapsedHours)} · 均速 ${money(burn)}/h`}</span>
			<span title="按本期累计均速预计耗尽时间与重置时间比较">{meter.etaHours === null ? "按均速 ETA 未知" : `按均速 ETA ${hours(meter.etaHours)}`}{meter.hoursToReset !== null ? ` · 距重置 ${hours(meter.hoursToReset)}` : ""}</span>
			<span title="相邻两次快照的额度差 ÷ 同期本地加权等效 Token">{meter.costPerMillionWeightedUsd === null ? "折算待校准" : `≈ ${meter.costPerMillionWeightedUsd.toFixed(2)} 美元/M 等效 Token`}</span>
		</div>
	</div>;
}

export function QuotaPanel({quota, loading, error, busy, notice, onRefreshCodex, onRefreshOpenCode, onOpenCockpit, onRetry}:{
	quota?: QuotaView;
	loading: boolean;
	error: string;
	busy: boolean;
	notice: string;
	onRefreshOpenCode: () => void;
	onRefreshCodex: () => void;
	onOpenCockpit: () => void;
	onRetry: () => void;
}){
	if (!quota) {
		return <section className="quota-card" aria-label="额度观测">
			<div className="quota-state">
				<p role="status">{error || (loading ? "正在读取额度缓存…" : "正在读取额度缓存…")}</p>
				{error && <Button onClick={onRetry}>重试</Button>}
			</div>
		</section>;
	}
	const opencode = quota.opencode;
	const auto = opencode.auto;
	const autoStopped = !!auto?.stopped;
	const autoSeconds = Math.max(1, Math.round((auto?.intervalMs ?? 30_000) / 1000));
	const cooldown = opencode.nextAllowedAt && Date.parse(opencode.nextAllowedAt) > Date.now();
	const canSync = !busy && (autoStopped || opencode.status !== "ok" || (!cooldown && !opencode.breakerUntil && opencode.dirty));
	const syncTitle = autoStopped ? "自动刷新已停止，手动同步成功后会恢复" : opencode.breakerUntil ? "上游失败熔断中，先读缓存" : cooldown ? "冷却中，先读缓存" : opencode.status !== "never" && !opencode.dirty ? "本端没有新消耗，不查上游" : "同步官方额度快照";
	return <div className="quota-panel">
		<div className="quota-summary" role="list" aria-label="渠道总览">
			{quota.channels.map(channel => <div className="quota-summary-item" role="listitem" key={channel.key}>
				<span>{channel.label}</span>
				<StatusBadge tone={channel.kind === "reserved" ? "muted" : channel.kind === "unlimited" ? "ok" : channel.status === "需登录" ? "err" : "active"}>{channel.status}</StatusBadge>
				{channel.detail && <small className="quota-meta">{channel.detail}</small>}
			</div>)}
		</div>
		{error && <p className="quota-error" role="alert">{error}</p>}
		{notice && <p className="quota-notice" role="status">{notice}</p>}

		<CodexCard data={quota.codex} busy={busy} refresh={onRefreshCodex}/>
		<section className="quota-card" aria-label="OpenCode Go 额度">
			<header className="quota-card-head">
				<div className="quota-title">
					<strong>OpenCode Go</strong>
					<StatusBadge tone={opencode.status === "ok" ? "ok" : opencode.status === "never" ? "muted" : "err"}>
						{opencode.status === "ok" ? (opencode.breakerUntil ? "熔断" : "缓存") : opencode.status === "never" ? "未同步" : "需登录"}
					</StatusBadge>
					{opencode.observedAt && <span className="quota-meta">{`更新于 ${when(opencode.observedAt)}`}</span>}
				</div>
				<div className="quota-actions">
					<Button className="quota-btn" disabled={!canSync} title={syncTitle} onClick={onRefreshOpenCode}>
						<Icon slot="refresh" size={14}/><span>{busy ? "同步中…" : "同步额度"}</span>
					</Button>
					<Button className="quota-btn" onClick={onOpenCockpit}><span>管理 Cockpit</span></Button>
				</div>
			</header>
			{auto && <p className={autoStopped ? "quota-error" : "quota-meta"} role={autoStopped ? "alert" : "status"}>
				{autoStopped ? (auto.message ?? `自动刷新已停止${auto.reason ? `（${auto.reason}）` : ""}`)
					: `每 ${autoSeconds} 秒自动刷新额度${auto.lastError ? ` · 上次失败：${auto.lastError}（下一轮重试）` : ""}`}
				{auto.lastAttemptAt ? ` · 最近尝试 ${when(auto.lastAttemptAt)}` : ""}
			</p>}
			{opencode.status === "never" && <p className="quota-state-line">尚未同步<small className="quota-meta">首次同步会请求一次 OpenCode Console</small></p>}
			{opencode.status !== "never" && opencode.status !== "ok" && <p className="quota-error" role="alert">{opencode.message ?? "OpenCode 额度不可用"}</p>}
			{opencode.status === "ok" && <>
				<div className="quota-meters">
					{opencode.meters.length === 0 && <p className="quota-state-line">没有可读的额度窗口</p>}
					{opencode.meters.map(meter => <MeterRow key={meter.key} meter={meter}/>)}
				</div>
				<QuotaCurvePanel meters={opencode.meters}/>
				<p className="quota-meta">{opencode.product ? `套餐 ${opencode.product}` : ""}{opencode.termEndsAt ? ` · 到期 ${when(opencode.termEndsAt)}` : ""}{opencode.sampleCount > 0 ? ` · 快照样本 ${opencode.sampleCount}` : ""}{!opencode.dirty ? " · 本端无新消耗" : ""}</p>
			</>}
		</section>

		<section className="quota-card" aria-label="Cockpit GPT Codex 额度">
			<header className="quota-card-head">
				<div className="quota-title">
					<strong>Cockpit GPT / Codex</strong>
					<StatusBadge tone={quota.cockpit.status === "ok" ? "ok" : "muted"}>{quota.cockpit.status === "never" ? "未同步" : "缓存"}</StatusBadge>
					{quota.cockpit.observedAt && <span className="quota-meta">{`更新于 ${when(quota.cockpit.observedAt)}`}</span>}
				</div>
				<div className="quota-actions"><Button className="quota-btn" onClick={onOpenCockpit}>打开 Cockpit</Button></div>
			</header>
			{quota.cockpit.status === "never"
				? <p className="quota-state-line">尚未读取<small className="quota-meta">在 Cockpit 打开一次或手动刷新配额后显示</small></p>
				: <div className="quota-accounts">
					{quota.cockpit.accounts.length === 0 && <p className="quota-state-line">暂无 Codex 账号</p>}
					{quota.cockpit.accounts.map(account => <div className="quota-account" key={account.id}>
						<div className="quota-account-head">
							<strong>{account.plan ?? account.id}</strong>
							<StatusBadge tone={account.requiresReauth ? "err" : account.membership === "active" ? "ok" : "muted"}>{account.requiresReauth ? "需重新授权" : account.membership === "active" ? "在池" : account.membership === "paused" ? "已暂停" : "未入池"}</StatusBadge>
							{account.quotaFailed && <StatusBadge tone="warn">数据可能过期</StatusBadge>}
							{account.breakerUntil && <StatusBadge tone="err">熔断中</StatusBadge>}
						</div>
						<div className="quota-detail-grid">
							<span>{`5 小时 ${pct(account.hourlyPercent)}${account.hourlyPercent !== null ? "" : ""}`}</span>
							<span>{account.hourlyBurnPerHour === null ? "燃速待校准" : `燃速 -${account.hourlyBurnPerHour}%/h`}{account.hourlyEtaHours !== null ? ` · ETA ${hours(account.hourlyEtaHours)}` : ""}</span>
							<span>{`每周 ${pct(account.weeklyPercent)}`}</span>
							<span>{account.weeklyBurnPerHour === null ? "燃速待校准" : `燃速 -${account.weeklyBurnPerHour}%/h`}{account.weeklyEtaHours !== null ? ` · ETA ${hours(account.weeklyEtaHours)}` : ""}</span>
						</div>
					</div>)}
				</div>}
		</section>

		<section className="quota-card" aria-label="其他渠道">
			<div className="quota-other">
				<span>本地 intranet</span><StatusBadge tone="ok">无限额</StatusBadge><span className="quota-meta">{`今日 ${Math.round(quota.local.todayTokens)} Token`}</span>
			</div>
			<div className="quota-other">
				<span>OpenRouter</span><StatusBadge tone="muted">预留</StatusBadge><span className="quota-meta">未接入</span>
			</div>
		</section>
	</div>;
}

