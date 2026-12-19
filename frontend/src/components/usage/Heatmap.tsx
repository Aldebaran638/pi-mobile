// GitHub 风格年度热力图: 53 周 × 7 天, 按天着色, 有调用自动打卡。
// 手机优先: 最近日期在右, 可切年; 点某天选中, 不弹层。
import {useMemo} from "react";
import type {UsageDay} from "../../domain/apps";

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

export type HeatmapCell = { date: string; total: number; requests: number; checked: boolean };

/** 生成某一年的 53×7 格子。第一周从周一开始, 与 GitHub 一致。 */
export function buildYear(year: number, days: UsageDay[], endYear: number): HeatmapCell[][] {
	const byDay = new Map(days.map((d) => [d.date, d]));
	const lead = (new Date(year, 0, 1).getDay() + 6) % 7; // 周一起始
	const start = new Date(year, 0, 1 - lead);
	const weeks: HeatmapCell[][] = [];
	const cursor = new Date(start);
	while (cursor.getFullYear() <= endYear && weeks.length < 53) {
		const week: HeatmapCell[] = [];
		for (let i = 0; i < 7; i++) {
			const date = keyOf(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
			const rec = byDay.get(date);
			week.push({date, total: rec?.total ?? 0, requests: rec?.requests ?? 0, checked: (rec?.requests ?? 0) > 0});
			cursor.setDate(cursor.getDate() + 1);
		}
		weeks.push(week);
	}
	return weeks;
}

/** 连续使用纪录: 当前与最长连续天数、活跃天数、单日峰值、常用时段、最常用模型。 */
export function buildRecords(days: UsageDay[], hours: {hour: number; requests: number; total: number}[], models: {provider: string; model: string; total: number; requests: number}[]) {
	const active = days.filter((d) => d.requests > 0).map((d) => d.date).sort();
	const set = new Set(active);
	// 按日期字符串逐日推进, 不走毫秒差, 避免夏令时把相邻两天算断。
	const nextDay = (date: string) => {
		const d = new Date(`${date}T00:00:00`);
		d.setDate(d.getDate() + 1);
		return keyOf(d.getFullYear(), d.getMonth(), d.getDate());
	};
	// 当前连续: 今天有调用就从今天数, 否则从昨天数; 断一天就停。
	const shift=(date:string,by:number)=>{
		const d=new Date(`${date}T00:00:00`);
		d.setDate(d.getDate()+by);
		return keyOf(d.getFullYear(),d.getMonth(),d.getDate());
	};
	const today=keyOf(new Date().getFullYear(),new Date().getMonth(),new Date().getDate());
	let cursorDate=set.has(today)?today:shift(today,-1);
	let current=0;
	while(set.has(cursorDate)){current++;cursorDate=shift(cursorDate,-1);}
	let longest = 0, run = 0;
	let prev: string | null = null;
	for (const date of active) {
		run = prev && nextDay(prev) === date ? run + 1 : 1;
		longest = Math.max(longest, run);
		prev = date;
	}
	const peak = days.reduce((best, d) => (d.total > best.total ? d : best), {date: "", total: 0, requests: 0} as UsageDay);
	const topHour = hours.reduce((best, h) => (h.requests > best.requests ? h : best), {hour: 0, requests: 0, total: 0});
	const topModel = models[0];
	return {
		activeDays: active.length,
		currentStreak: current,
		longestStreak: longest,
		peakDay: peak.requests > 0 ? peak : null,
		topHour: topHour.requests > 0 ? topHour : null,
		topModel: topModel && topModel.requests > 0 ? topModel : null,
	};
}

export default function Heatmap({weeks,metric,onPick,selected}:{weeks: HeatmapCell[][];metric: "total"|"requests";onPick:(date: string)=>void;selected: string|null}) {
	const max = useMemo(()=>{
		let m = 0;
		for (const week of weeks) for (const cell of week) m = Math.max(m, metric === "total" ? cell.total : cell.requests);
		return m;
	},[weeks,metric]);
	const level = (cell: HeatmapCell) => {
		const v = metric === "total" ? cell.total : cell.requests;
		if (v <= 0) return 0;
		return 1 + Math.min(3, Math.floor((v / max) * 3));
	};
	return (
		<div className="cp-heat" role="grid" aria-label="年度用量热力图">
			{weeks.map((week,w)=>(
				<div className="cp-heat-row" key={w}>
					{week.map((cell)=>(
						<button
							key={cell.date}
							type="button"
							role="gridcell"
							aria-label={`${cell.date} ${metric === "total" ? "用量" : "请求"} ${metric === "total" ? cell.total : cell.requests}`}
							className={`cp-heat-cell lv${level(cell)}${cell.date === selected ? " sel" : ""}`}
							onClick={()=>onPick(cell.date)}
						/>
					))}
				</div>
			))}
		</div>
	);
}
