import type { QuotaView } from "../../domain/quota";
import { Button } from "../common/Controls";
import { StatusBadge } from "../common/Status";
import { CodexCurvePanel } from "./CodexCurve";

const time = (t: number) =>
	new Date(t).toLocaleString("zh-CN", {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	});
const num = (n: number) => n.toLocaleString("zh-CN");
const ratio = (value: number | null) => value === null ? "未知" : `${Number(value.toPrecision(3))}×`;
export function CodexCard({ data, busy, refresh }: { data: QuotaView["codex"]; busy: boolean; refresh: () => void }) {
	const now = Date.now();
	return (
		<section className="quota-card" aria-label="Pi Codex 额度">
			<header className="quota-card-head">
				<div className="quota-title">
					<strong>Codex · {data?.plan === "plus" ? "ChatGPT Plus" : (data?.plan ?? "Pi")}</strong>
					{!!data?.at && <span className="quota-meta">{time(data.at)} 更新</span>}
				</div>
				<Button className="quota-btn" disabled={busy} onClick={refresh}>
					刷新 Codex
				</Button>
			</header>
			{data?.error ? (
				<p className="quota-error">同步失败，请检查 Pi 登录或稍后重试。{data.at ? "下方为上次快照。" : ""}</p>
			) : (
				!data && <span className="quota-meta">等待首次同步</span>
			)}
			{data?.meters.map((m) => {
				const early = m.eta !== null && m.eta < m.reset;
				const stale = data.error || now - data.at > 180000 || now >= m.reset;
				const exhausted = m.used >= 100;
				return (
					<div className="quota-meter" key={m.duration}>
						<div className="quota-meter-head">
							<strong>{m.duration === 18000000 ? "5 小时" : "7 天"}</strong>
							<StatusBadge tone={stale ? "muted" : exhausted ? "err" : early ? "warn" : m.rate ? "ok" : "muted"}>
								{stale ? "待更新" : exhausted ? "已用完" : early ? "预计提前用完" : m.rate ? "预计够用" : "暂无消耗"}
							</StatusBadge>
							<span className="quota-percent">剩余 {100 - m.used}%</span>
						</div>
						<div className="quota-bar">
							<i style={{ width: `${100 - m.used}%` }} />
						</div>
						<div className="quota-detail-grid">
							<span>重置 {time(m.reset)}</span>
							<span>平均 {m.rate.toFixed(2)}% / 小时</span>
							{!stale && early && !exhausted && m.eta !== null && <span>预计耗尽 {time(m.eta)}</span>}
						</div>
						{!m.models.length && <span className="quota-meta">本窗口暂无 Pi 调用</span>}
						{m.models.map((r) => (
							<div className="quota-meta" key={r.model}>
								<div>{r.model} · {num(r.total)} token</div>
								<div>
									输入 {num(r.tokens.input)} · 缓存读 {num(r.tokens.cacheRead)} · 写入 {num(r.tokens.cacheWrite)} · 输出 {num(r.tokens.output)}
									{r.tokens.reasoning > 0 && `（其中推理 ${num(r.tokens.reasoning)}）`}
								</div>
								{r.weights ? (
									<>
										<div>
											相对权重 · {r.samples} 组样本：输入 1× · 缓存读 {ratio(r.weights.cacheRead)} · 写入 {ratio(r.weights.cacheWrite)} · 输出 {ratio(r.weights.output)}
										</div>
										<div>{r.perPoint === null ? "每 1% 暂无法折算" : `每 1% ≈ ${num(r.perPoint)} 输入等效 token`}</div>
									</>
								) : (
									<div>
										权重学习中：已 {r.samples} 组有效变化{r.samples ? "，需更多不同构成" : ""}
									</div>
								)}
							</div>
						))}
					</div>
				);
			})}
			<CodexCurvePanel data={data}/>
			<span className="quota-meta">
				按账号各窗口开始至今的平均速度预测。Token 只计 Pi 与 Pi Mobile，按模型分非缓存输入、缓存读、缓存写、输出（含推理，不重复计数）。相对权重以输入为 1，由单模型额度变化估算，不采用 API 单价；样本不足或构成难区分时不报系数。其他客户端也会消耗额度，估算可能偏差。
			</span>
		</section>
	);
}
