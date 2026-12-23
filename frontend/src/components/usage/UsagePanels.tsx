// 用量观测分区：窗口汇总、明细列表、年度打卡与某天详情弹窗（全部走底座组件与语义令牌）。
import {Button} from "../common/Controls";
import {CustomModule} from "../common/CustomModule";
import {Icon} from "../common/Icon";
import {StatusBadge} from "../common/Status";
import {ModalSheet} from "../overlays/ModalSheet";
import Heatmap, {buildRecords, type HeatmapCell} from "./Heatmap";
import type {AiUsage} from "../../domain/apps";
import "./quota.css";

export function compact(value: number){
	if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
	if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M`;
	if (value >= 1e3) return `${(value / 1e3).toFixed(0)}k`;
	return String(value);
}

export type UsageWindows = { today: {requests: number; total: number}; d7: {requests: number; total: number}; d30: {requests: number; total: number}; all: {requests: number; total: number} };

export function UsageSummary({data, windows, loading, error, onRetry}:{
	data?: AiUsage;
	windows?: UsageWindows;
	loading: boolean;
	error: string;
	onRetry: () => void;
}){
	const known = data?.totalKnown;
	const items: [string, {requests: number; total: number}][] = windows
		? [["今天", windows.today], ["近 7 天", windows.d7], ["近 30 天", windows.d30], ["累计", windows.all]]
		: [];
	return <div className="quota-panel">
		<div className="quota-stat-grid">
			{items.length === 0 && <div className="quota-state-line" role="status">正在统计窗口…</div>}
			{items.map(([label, value]) => <div className="quota-stat" key={label}>
				<span className="quota-stat-label">{label}</span>
				<strong>{compact(value.total)}</strong>
				<span className="quota-meta">{`${value.requests} 次`}</span>
			</div>)}
		</div>
		{loading && !data && <div className="quota-state-line" role="status">正在统计…</div>}
		{error && <div className="quota-state"><span role="alert" className="quota-error">{error}</span><Button onClick={onRetry}>重试</Button></div>}
		{data && known && <section className="quota-card" aria-label="已知用量汇总">
			<header className="quota-card-head">
				<div className="quota-title"><strong>已知用量</strong>
					{data.unknown.requests > 0 && <StatusBadge tone="warn">{`另有 ${data.unknown.requests} 次无 Token`}</StatusBadge>}
					{data.unattributed.requests > 0 && <StatusBadge tone="muted">{`未归类 ${data.unattributed.requests} 次`}</StatusBadge>}
				</div>
				<span className="quota-meta">{data.coverage.lastAt ? `最近 ${data.coverage.lastAt.slice(0, 16).replace("T", " ")}` : "暂无记录"}</span>
			</header>
			<div className="quota-kv-grid">
				<span>请求</span><strong>{known.requests}</strong>
				<span>输入</span><strong>{compact(known.input)}</strong>
				<span>输出</span><strong>{compact(known.output)}</strong>
				<span>缓存读</span><strong>{compact(known.cacheRead)}</strong>
				<span>缓存写</span><strong>{compact(known.cacheWrite)}</strong>
				<span>合计</span><strong>{compact(known.total)}</strong>
			</div>
		</section>}
	</div>;
}

export function UsageDetails({data}:{data?: AiUsage}){
	if (!data) return <section className="quota-card"><p className="quota-state-line" role="status">正在读取明细…</p></section>;
	const peak = Math.max(1, ...data.days.map(day => day.total));
	const modelPeak = Math.max(1, ...data.models.map(model => model.total));
	return <div className="quota-panel">
		{data.days.length === 0 && <section className="quota-card"><p className="quota-state-line">这段时间没有已记录的调用。</p></section>}
		{data.days.length > 0 && <section className="quota-card" aria-label="每天用量">
			<header className="quota-card-head"><div className="quota-title"><strong>每天用量</strong></div></header>
			<div className="quota-rows">
				{data.days.map(day => <div className="quota-row" key={day.date}>
					<span className="quota-row-label">{day.date.slice(5)}</span>
					<div className="quota-bar"><i style={{width: `${Math.min(100, day.total / peak * 100)}%`}}/></div>
					<span className="quota-row-value">{compact(day.total)}</span>
				</div>)}
			</div>
		</section>}
		{data.models.length > 0 && <section className="quota-card" aria-label="按模型">
			<header className="quota-card-head"><div className="quota-title"><strong>按模型</strong></div></header>
			<div className="quota-rows">
				{data.models.map(model => <div className="quota-row" key={`${model.provider}/${model.model}`}>
					<span className="quota-row-label" title={`${model.provider}/${model.model}`}>{`${model.provider}/${model.model}`}</span>
					<div className="quota-bar"><i style={{width: `${Math.min(100, model.total / modelPeak * 100)}%`}}/></div>
					<span className="quota-row-value">{`${compact(model.total)} · ${model.requests} 次`}</span>
				</div>)}
			</div>
		</section>}
		<section className="quota-card" aria-label="异常与未归类">
			<div className="quota-other"><span>未上报用量</span><StatusBadge tone={data.unknown.requests > 0 ? "warn" : "muted"}>{`${data.unknown.requests} 次`}</StatusBadge><span className="quota-meta">{`无返回 ${data.unknown.noUsage} · 中断 ${data.unknown.interrupted}`}</span></div>
			<div className="quota-other"><span>未归类会话</span><StatusBadge tone={data.unattributed.requests > 0 ? "warn" : "muted"}>{`${data.unattributed.requests} 次`}</StatusBadge><span className="quota-meta">{data.unattributed.providers.join("、") || "无"}</span></div>
		</section>
		{data.records.items.length > 0 && <section className="quota-card" aria-label="逐笔记录">
			<header className="quota-card-head"><div className="quota-title"><strong>逐笔记录</strong><span className="quota-meta">{`${data.records.total} 笔`}</span></div></header>
			<div className="quota-day-records">
				{data.records.items.map((record, index) => <div className="quota-day-record" key={`${record.t}-${index}`}>
					<span>{new Date(record.t).toLocaleString()}</span><span>{`${record.provider}/${record.model}`}</span><span>{record.purpose}</span><span>{record.status === "ok" ? "已上报" : record.status === "interrupted" ? "中断" : "无用量"}</span>
				</div>)}
			</div>
		</section>}
	</div>;
}

export function StreakPanel({weeks, records, year, years, metric, onYear, onMetric, picked, dayData, onPick, onCloseDay}:{
	weeks: HeatmapCell[][];
	records: ReturnType<typeof buildRecords> | null;
	year: number;
	years: number[];
	metric: "total" | "requests";
	onYear: (year: number) => void;
	onMetric: (metric: "total" | "requests") => void;
	picked: string | null;
	dayData?: AiUsage;
	onPick: (date: string) => void;
	onCloseDay: () => void;
}){
	const dayOpen = Boolean(picked && dayData);
	const hourPeak = Math.max(1, ...(dayData?.hours.map(hour => hour.requests) ?? [1]));
	const modelPeak = Math.max(1, ...(dayData?.models.map(model => model.total) ?? [1]));
	return <div className="quota-panel">
		<CustomModule registryId="usage-heatmap" title={`${year} 年打卡`} subtitle="点一天看当天详情" action={<div className="quota-actions">
			{years.map(item => <Button key={item} className="quota-chip" aria-pressed={item === year} onClick={() => onYear(item)}>{item}</Button>)}
			<Button className="quota-chip" aria-pressed={metric === "total"} onClick={() => onMetric("total")}>Token</Button>
			<Button className="quota-chip" aria-pressed={metric === "requests"} onClick={() => onMetric("requests")}>请求</Button>
		</div>}>
			<Heatmap weeks={weeks} metric={metric} onPick={onPick} selected={picked}/>
		</CustomModule>
		{records && <section className="quota-card" aria-label="个人纪录">
			<header className="quota-card-head"><div className="quota-title"><strong>个人纪录</strong></div></header>
			<div className="quota-kv-grid">
				<span>当前连续</span><strong>{`${records.currentStreak} 天`}</strong>
				<span>最长连续</span><strong>{`${records.longestStreak} 天`}</strong>
				<span>活跃天数</span><strong>{records.activeDays}</strong>
				<span>单日峰值</span><strong>{records.peakDay ? compact(records.peakDay.total) : "—"}</strong>
				<span>常用时段</span><strong>{records.topHour ? `${String(records.topHour.hour).padStart(2, "0")}:00` : "—"}</strong>
				<span>最常用模型</span><strong>{records.topModel ? records.topModel.model : "—"}</strong>
			</div>
		</section>}
		<ModalSheet open={dayOpen} onClose={onCloseDay} className="quota-day-modal" label="某天用量详情">
			<header className="quota-card-head">
				<div className="quota-title"><strong>{`${picked ?? ""} 详情`}</strong>{dayData && <span className="quota-meta">{`${dayData.records.total} 笔`}</span>}</div>
				<Button className="quota-close" aria-label="关闭详情" onClick={onCloseDay}><Icon slot="ui.x" size={16}/></Button>
			</header>
			{dayData && <>
				{dayData.hours.some(hour => hour.requests > 0)
					? <div className="quota-rows">{dayData.hours.filter(hour => hour.requests > 0).map(hour => <div className="quota-row" key={hour.hour}>
						<span className="quota-row-label">{`${String(hour.hour).padStart(2, "0")}:00`}</span>
						<div className="quota-bar"><i style={{width: `${Math.min(100, hour.requests / hourPeak * 100)}%`}}/></div>
						<span className="quota-row-value">{`${hour.requests} 次`}</span>
					</div>)}</div>
					: <p className="quota-state-line">这一天没有已记录的调用。</p>}
				{dayData.models.length > 0 && <div className="quota-rows">
					{dayData.models.map(model => <div className="quota-row" key={`${model.provider}/${model.model}`}>
						<span className="quota-row-label">{model.model}</span>
						<div className="quota-bar"><i style={{width: `${Math.min(100, model.total / modelPeak * 100)}%`}}/></div>
						<span className="quota-row-value">{`${model.requests} 次`}</span>
					</div>)}
				</div>}
				{dayData.records.items.length > 0 && <div className="quota-day-records" aria-label="逐笔调用">
					{dayData.records.items.map((record, index) => {
						const when = new Date(record.t).toLocaleTimeString();
						const state = record.status === "interrupted" ? "中断" : record.status !== "ok" ? "无用量" : "";
						return <div className="quota-day-record" key={`${record.t}-${index}`}>
							<span>{when}</span><span>{`${record.provider}/${record.model}`}</span><span>{record.purpose}</span><span>{state}</span>
						</div>;
					})}
				</div>}
			</>}
		</ModalSheet>
	</div>;
}
