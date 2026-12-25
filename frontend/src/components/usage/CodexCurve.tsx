// Codex 额度消耗曲线：5 小时与 7 天窗口切换，复用统一图表面板。
import {useState} from "react";
import type {QuotaView} from "../../domain/quota";
import {SegmentedControl} from "../common/Atoms";
import {ConsumptionChart, type ChartAxis, type ChartStat} from "./QuotaCurve";

type CodexData = NonNullable<QuotaView["codex"]>;
type CodexMeter = CodexData["meters"][number];
type WindowKey = "fiveHour" | "week";

const keyOf = (duration: number): WindowKey => duration === 18_000_000 ? "fiveHour" : "week";
const labelOf = (duration: number) => duration === 18_000_000 ? "5 小时" : "7 天";
const when = (value: number | null | undefined) => {
	if (value === null || value === undefined || !Number.isFinite(value)) return "—";
	const date = new Date(value);
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const pct = (value: number) => `${Math.round(value * 10) / 10}%`;
const hours = (value: number | null) => {
	if (value === null) return "—";
	if (value <= 0) return "已耗尽";
	if (value < 1) return `${Math.round(value * 60)}m`;
	return `${value.toFixed(1)}h`;
};

export function CodexCurvePanel({data}: {data?: CodexData}) {
	const [selected, setSelected] = useState<WindowKey>("fiveHour");
	const meters = data?.meters ?? [];
	const active = meters.find(meter => keyOf(meter.duration) === selected) ?? meters[0];
	if (!data || !active) return null;
	const windowKey = keyOf(active.duration);
	const curve = active.curve ?? [];
	const last = curve[curve.length - 1];
	const remaining = 100 - active.used;
	const etaHours = active.eta === null ? null : Math.max(0, (active.eta - data.at) / 3_600_000);
	const stats: ChartStat[] = [
		{label: "窗口已用", value: last ? pct(last.usedPercent) : pct(active.used)},
		{label: "窗口剩余", value: pct(remaining)},
		{label: "累计均速", value: `${active.rate.toFixed(2)}%/h`},
		{label: "预计耗尽", value: active.used >= 100 ? "已耗尽" : hours(etaHours), hint: active.eta === null ? "按窗口起点至今平均速度推演" : when(active.eta)},
	];
	const axis: ChartAxis = windowKey === "fiveHour" ? "hours" : "week";
	return <section className="quota-chart" aria-label="Codex 额度消耗曲线">
		<header className="quota-chart-head">
			<div className="quota-chart-heading">
				<strong>消耗曲线</strong>
				<span className="quota-chart-window">{`${labelOf(active.duration)}窗口 · 已用 ${last ? pct(last.usedPercent) : pct(active.used)}`}</span>
			</div>
			<SegmentedControl<WindowKey> value={windowKey} label="选择 Codex 额度窗口"
				onChange={setSelected}
				options={meters.map(meter => ({value: keyOf(meter.duration), text: labelOf(meter.duration)}))}/>
		</header>
		<ConsumptionChart label={labelOf(active.duration)} points={curve} stats={stats} axis={axis}
			emptyDetail="Codex 每分钟同步额度，至少需要 2 次快照形成曲线"
			footer={<>
				<span>{`本期起 ${when(active.reset - active.duration)}`}</span>
				<span>{`重置 ${when(active.reset)}`}</span>
				<span>{`${curve.length} 个采样点`}</span>
			</>}/>
	</section>;
}
