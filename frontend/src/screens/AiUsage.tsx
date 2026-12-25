// 用量与额度观测：额度风险 / 用量汇总 / 年度打卡 / 明细四段；默认读本地缓存，不自动请求上游。
import {useCallback, useEffect, useMemo, useState} from "react";
import {SegmentedControl} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {buildRecords, buildYear} from "../components/usage/Heatmap";
import {QuotaPanel} from "../components/usage/QuotaPanel";
import {StreakPanel, UsageDetails, UsageSummary} from "../components/usage/UsagePanels";
import {UsageFilters} from "../components/usage/UsageFilters";
import {useRequest} from "../hooks/useRequest";
import {api, navigate} from "../store/runtime";
import "./cockpit.css";
import "../components/usage/quota.css";

type Tab = "quota" | "usage" | "streak" | "details";

const day = (offset: number) => {
	const date = new Date(Date.now() - offset * 24 * 3600 * 1000);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const yearDays = (year: number) => ({from: `${year}-01-01`, to: `${year}-12-31`});

export default function AiUsageScreen(){
	const [tab, setTab] = useState<Tab>("quota");
	const [range, setRange] = useState({from: day(6), to: day(0)});
	const [provider, setProvider] = useState("");
	const [model, setModel] = useState("");
	const [page, setPage] = useState(1);
	const [refresh, trigger] = useState(0);
	const [quotaTick, setQuotaTick] = useState(0);
	const [backfilling, setBackfilling] = useState(false);
	const [year, setYear] = useState(new Date().getFullYear());
	const [metric, setMetric] = useState<"total" | "requests">("total");
	const [picked, setPicked] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [quotaNotice, setQuotaNotice] = useState("");

	const params = useMemo(() => ({
		...range, ...(provider ? {provider} : {}), ...(model ? {model} : {}), ...(page > 1 ? {page: String(page)} : {}),
	}), [range, provider, model, page]);
	const load = useMemo(() => (signal: AbortSignal) => api.aiUsage(params, signal), [params]);
	const {data, error, loading} = useRequest(load, refresh, true);
	const quotaLoad = useCallback((signal: AbortSignal) => api.quota(signal), []);
	const {data: quota, error: quotaError, loading: quotaLoading} = useRequest(quotaLoad, quotaTick, true);

	const yearParams = useMemo(() => yearDays(year), [year]);
	const yearLoad = useMemo(() => (signal: AbortSignal) => api.aiUsage(yearParams, signal), [yearParams]);
	const {data: yearData} = useRequest(yearLoad, refresh, true);
	const allLoad = useMemo(() => (signal: AbortSignal) => api.aiUsage({}, signal), []);
	const {data: allData} = useRequest(allLoad, refresh, true);
	const dayLoad = useMemo(() => (signal: AbortSignal) => picked ? api.aiUsage({from: picked, to: picked}, signal) : Promise.resolve(undefined), [picked]);
	const {data: dayData} = useRequest(dayLoad, refresh, true);

	const windows = useMemo(() => {
		if (!allData) return undefined;
		const by = new Map(allData.days.map(item => [item.date, item]));
		const sum = (from: Date, to: Date) => {
			let requests = 0, total = 0;
			const cursor = new Date(from);
			while (cursor <= to) {
				const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
				const item = by.get(key);
				if (item) { requests += item.requests; total += item.total; }
				cursor.setDate(cursor.getDate() + 1);
			}
			return {requests, total};
		};
		const today = new Date();
		const back = (days: number) => { const date = new Date(); date.setDate(date.getDate() - (days - 1)); return date; };
		const all = [...by.values()].reduce((acc, item) => ({requests: acc.requests + item.requests, total: acc.total + item.total}), {requests: 0, total: 0});
		return {today: sum(today, today), d7: sum(back(7), today), d30: sum(back(30), today), all};
	}, [allData]);

	const years = useMemo(() => {
		const set = new Set([year, ...(allData?.days ?? yearData?.days ?? []).map(item => Number(item.date.slice(0, 4)))]);
		return [...set].sort((a, b) => b - a);
	}, [year, allData, yearData]);
	const records = useMemo(() => allData ? buildRecords(allData.days, allData.hours, allData.models) : null, [allData]);
	const weeks = useMemo(() => buildYear(year, yearData?.days ?? [], year), [year, yearData]);

	// 后台补录完成后再刷新一次；页面打开不自动触发。
	useEffect(() => {
		if (!backfilling) return;
		const timer = setTimeout(() => trigger(value => value + 1), 3000);
		return () => clearTimeout(timer);
	}, [backfilling]);

	const backfill = async () => {
		setBackfilling(true);
		try { await api.aiUsageBackfill(); }
		catch { trigger(value => value + 1); }
		finally { setBackfilling(false); }
	};
	useEffect(() => {
		if (tab !== "quota") return;
		const reload = () => { if (!document.hidden) setQuotaTick(n => n + 1); };
		const timer = setInterval(reload, 60000);
		document.addEventListener("visibilitychange", reload);
		return () => {clearInterval(timer); document.removeEventListener("visibilitychange", reload);};
	}, [tab]);
	const syncQuota = async (channel: "opencode-go" | "openai-codex") => {
		setSyncing(true);
		setQuotaNotice("");
		try {
			const result = await api.quotaRefresh(channel);
			setQuotaNotice(result.result.message);
			setQuotaTick(value => value + 1);
			trigger(value => value + 1);
		} catch (cause) {
			setQuotaNotice(cause instanceof Error ? cause.message : "同步失败");
		} finally {
			setSyncing(false);
		}
	};
	const pick = (date: string) => setPicked(current => current === date ? null : date);
	const providers = [...new Set(data?.models.map(item => item.provider) ?? [])];
	const models = [...new Set((data?.models.filter(item => !provider || item.provider === provider) ?? []).map(item => item.model))];

	return <section className="cockpit usage-page">
		<header className="usage-head">
			<h1>用量与额度</h1>
			<span className="quota-meta">{`本端 ${quota?.local.requests ?? 0} 次调用 · 等效 ${Math.round(quota?.local.weightedTokens ?? 0)}`}</span>
		</header>
		<SegmentedControl label="观测分区" value={tab} onChange={setTab} options={[
			{value: "quota", text: "额度"},
			{value: "usage", text: "用量"},
			{value: "streak", text: "打卡"},
			{value: "details", text: "明细"},
		]}/>
		{tab === "quota" && <QuotaPanel quota={quota} loading={quotaLoading} error={quotaError ?? ""} busy={syncing} notice={quotaNotice}
			onRefreshOpenCode={() => void syncQuota("opencode-go")} onRefreshCodex={() => void syncQuota("openai-codex")} onOpenCockpit={() => navigate({screen: "cockpit"})} onRetry={() => setQuotaTick(value => value + 1)}/>}
		{tab === "usage" && <>
			<UsageFilters range={range} provider={provider} model={model} providers={providers} models={models}
				backfilling={backfilling} busy={loading} onRange={next => { setRange(next); setPage(1); }}
				onProvider={value => { setProvider(value); setModel(""); setPage(1); }}
				onModel={value => { setModel(value); setPage(1); }} onBackfill={() => void backfill()}/>
			<UsageSummary data={data} windows={windows} loading={loading} error={error ?? ""} onRetry={() => trigger(value => value + 1)}/>
		</>}
		{tab === "streak" && <StreakPanel weeks={weeks} records={records} year={year} years={years} metric={metric}
			onYear={setYear} onMetric={setMetric} picked={picked} dayData={picked ? dayData : undefined}
			onPick={pick} onCloseDay={() => setPicked(null)}/>}
		{tab === "details" && <>
			<UsageDetails data={data}/>
			{data && data.records.total > data.records.pageSize && <div className="usage-pager">
				<Button disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>上一页</Button>
				<span className="quota-meta">{`第 ${data.records.page} / ${Math.ceil(data.records.total / data.records.pageSize)} 页`}</span>
				<Button disabled={data.records.page * data.records.pageSize >= data.records.total} onClick={() => setPage(value => value + 1)}>下一页</Button>
			</div>}
		</>}
	</section>;
}
