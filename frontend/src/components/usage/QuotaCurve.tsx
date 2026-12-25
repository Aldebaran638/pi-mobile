// OpenCode 额度消耗曲线：当前窗口切换 + 0–100% 折线视图，主题令牌绘制；Codex 复用图表面板。
import {useId, useMemo, useState} from "react";
import type {QuotaMeter} from "../../domain/quota";
import {SegmentedControl} from "../common/Atoms";

export type CurvePoint = {at: number; usedPercent: number};
export type ChartStat = {label: string; value: string; hint?: string};

const EMPTY: CurvePoint[] = [];
const money = (microCents: number) => `$${(microCents / 1e8).toFixed(2)}`;
const pct = (value: number) => `${Math.round(value * 10) / 10}%`;
const hours = (value: number | null) => {
	if (value === null) return "—";
	if (value <= 0) return "已耗尽";
	if (value < 1) return `${Math.round(value * 60)}m`;
	return `${value.toFixed(1)}h`;
};
const when = (iso: string | number | null | undefined) => {
	if (iso === null || iso === undefined) return "—";
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "—";
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export type ChartAxis = "hours" | "week" | "month";
type AxisTick = {at: number; x: number; main: string; sub?: string};

const pad2 = (value: number) => String(value).padStart(2, "0");
const dateOf = (at: number) => {
	const date = new Date(at);
	return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};
const clockOf = (at: number) => {
	const date = new Date(at);
	return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

function axisTicks(firstAt: number, lastAt: number, axis: ChartAxis): AxisTick[] {
	const span = Math.max(1, lastAt - firstAt);
	const raw: {at: number; main: string; sub?: string}[] = [];
	const push = (at: number, main: string, sub?: string) => raw.push({at, main, ...(sub ? {sub} : {})});
	if (axis === "hours") {
		const steps = [5, 10, 15, 30, 60, 120, 180, 360].map(minutes => minutes * 60_000);
		const step = steps.find(minutes => minutes >= span / 4) ?? steps[steps.length - 1]!;
		const sameDay = dateOf(firstAt) === dateOf(lastAt);
		for (let at = firstAt; at < lastAt - step * 0.55; at += step) {
			push(at, clockOf(at), sameDay ? undefined : dateOf(at));
		}
		push(lastAt, clockOf(lastAt), sameDay ? undefined : dateOf(lastAt));
	} else {
		const day = 24 * 3_600_000;
		const stepDays = axis === "week" ? 1 : Math.max(1, Math.ceil(span / day / 4));
		const step = stepDays * day;
		for (let at = firstAt; at < lastAt - step * 0.25; at += step) push(at, dateOf(at));
		push(lastAt, "现在");
	}
	const kept = raw.filter((tick, index) => index === 0 || tick.at - raw[index - 1]!.at >= span * 0.06);
	if (kept.at(-1)?.at !== lastAt) kept.push({at: lastAt, main: "现在"});
	return kept.map(tick => ({
		...tick,
		x: Math.max(0, Math.min(100, ((tick.at - firstAt) / span) * 100)),
	}));
}

function curveGeometry(points: CurvePoint[], axis: ChartAxis) {
	const first = points[0]!;
	const last = points[points.length - 1]!;
	const span = Math.max(1, last.at - first.at);
	const coords = points.map(point => ({
		x: ((point.at - first.at) / span) * 100,
		y: 100 - Math.max(0, Math.min(100, point.usedPercent)),
	}));
	const line = coords.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
	const area = `${line} L100,100 L0,100 Z`;
	const lastCoord = coords[coords.length - 1]!;
	return {line, area, lastCoord, first, last, ticks: axisTicks(first.at, last.at, axis)};
}

function Stat({label, value, hint}: ChartStat) {
	return <div className="quota-chart-stat">
		<span>{label}</span>
		<strong title={hint}>{value}</strong>
	</div>;
}

export function ConsumptionChart({label, points, stats, footer, emptyDetail, axis}: {
	label: string;
	points?: CurvePoint[];
	stats: ChartStat[];
	footer?: React.ReactNode;
	emptyDetail: string;
	axis: ChartAxis;
}) {
	const series = points ?? EMPTY;
	const geometry = useMemo(() => series.length >= 2 ? curveGeometry(series, axis) : null, [series, axis]);
	const gradientId = `quota-curve-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
	return <>
		<div className="quota-chart-stats" aria-label={`${label}消耗摘要`}>
			{stats.map(stat => <Stat key={stat.label} {...stat}/>)}
		</div>
		{geometry ? <>
			<div className="quota-chart-body">
				<div className="quota-chart-y" aria-hidden="true"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
				<div className="quota-chart-plot">
					<svg className="quota-chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
						aria-label={`${label}消耗曲线：${when(geometry.first.at)} 已用 ${pct(geometry.first.usedPercent)}，${when(geometry.last.at)} 已用 ${pct(geometry.last.usedPercent)}`}>
						<defs>
							<linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
								<stop offset="0%" className="quota-chart-stop-top"/>
								<stop offset="100%" className="quota-chart-stop-bottom"/>
							</linearGradient>
						</defs>
						{[0, 25, 50, 75, 100].map(y => <line key={`h${y}`} className="quota-chart-grid" x1="0" x2="100" y1={y} y2={y} vectorEffect="non-scaling-stroke"/>)}
						{geometry.ticks.map((tick, index) => <line key={`v${index}`} className="quota-chart-grid vertical" x1={tick.x} x2={tick.x} y1="0" y2="100" vectorEffect="non-scaling-stroke"/>)}
						<path className="quota-chart-area" d={geometry.area} fill={`url(#${gradientId})`}/>
						<path className="quota-chart-line" d={geometry.line} vectorEffect="non-scaling-stroke"/>
					</svg>
					<i className="quota-chart-dot" aria-hidden="true" style={{left: `${geometry.lastCoord.x}%`, top: `${geometry.lastCoord.y}%`}}/>
				</div>
				<div className="quota-chart-x" aria-hidden="true">
					{geometry.ticks.map((tick, index) => <span key={index}
						className={`quota-chart-tick${index === 0 ? " first" : index === geometry.ticks.length - 1 ? " last" : ""}`}
						style={{left: `${tick.x}%`}}>
						<b className={tick.sub ? undefined : "time-only"}>{tick.main}</b>
						{tick.sub && <i>{tick.sub}</i>}
					</span>)}
				</div>
			</div>
			{footer && <p className="quota-chart-foot">{footer}</p>}
		</> : <div className="quota-chart-empty" role="status">
			<span className="quota-chart-empty-line" aria-hidden="true"/>
			<strong>正在积累曲线样本</strong>
			<small>{emptyDetail}</small>
		</div>}
	</>;
}

export function QuotaCurvePanel({meters}: {meters: QuotaMeter[]}) {
	const [selected, setSelected] = useState<QuotaMeter["key"]>("fiveHour");
	const active = meters.find(meter => meter.key === selected) ?? meters[0];
	if (!active) return null;
	const curve = active.curve ?? EMPTY;
	const last = curve[curve.length - 1];
	const remaining = active.remainingPercent;
	const stats: ChartStat[] = [
		{label: "窗口已用", value: last ? pct(last.usedPercent) : "—"},
		{label: "窗口剩余", value: remaining === null ? "—" : `${Math.round(remaining)}%`},
		{label: "累计均速", value: active.burnMicroCentsPerHour === null ? "待校准" : `${money(active.burnMicroCentsPerHour)}/h`},
		{label: "预计耗尽", value: hours(active.etaHours), hint: active.etaHours === null ? "按窗口起点至今的累计均速推演" : undefined},
	];
	return <section className="quota-chart" aria-label="OpenCode 额度消耗曲线">
		<header className="quota-chart-head">
			<div className="quota-chart-heading">
				<strong>消耗曲线</strong>
				<span className="quota-chart-window">{`${active.label}窗口 · 已用 ${last ? pct(last.usedPercent) : "—"}`}</span>
			</div>
			<SegmentedControl<QuotaMeter["key"]> value={active.key} label="选择 OpenCode 额度窗口" onChange={setSelected}
				options={meters.map(meter => ({value: meter.key, text: meter.label}))}/>
		</header>
		<ConsumptionChart label={active.label} points={curve} stats={stats} emptyDetail="至少需要 2 次额度快照，30 秒自动刷新会补齐"
			axis={active.key === "fiveHour" ? "hours" : active.key}
			footer={<>
				<span>{`本期起 ${when(active.startsAt)}`}</span>
				<span>{`重置 ${when(active.resetsAt)}`}</span>
				<span>{`${curve.length} 个采样点`}</span>
			</>}/>
	</section>;
}
