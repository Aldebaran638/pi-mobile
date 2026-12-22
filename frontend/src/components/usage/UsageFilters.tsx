// 用量页筛选区：四个自绘触发按钮 + 浮层（月历 / 单选列表），不用原生 date/select——
// 手机 WebView 上原生控件点了不弹系统选择器。触发按钮放在这个组件里，screens 下不裸写 button。
import {useState} from "react";
import {Icon} from "../common/Icon";
import {Button} from "../common/Controls";
import {ChoiceSheet} from "./ChoiceSheet";
import {DateSheet} from "./DateSheet";

export function UsageFilters({range, provider, model, providers, models, backfilling, busy, onRange, onProvider, onModel, onBackfill}:{
  range: {from: string; to: string};
  provider: string;
  model: string;
  providers: string[];
  models: string[];
  backfilling: boolean;
  busy: boolean;
  onRange: (next: {from: string; to: string}) => void;
  onProvider: (value: string) => void;
  onModel: (value: string) => void;
  onBackfill: () => void;
}){
  const [sheet, setSheet] = useState<"from" | "to" | "provider" | "model">();
  const providerOptions = [{value: "", label: "全部"}, ...providers.map(value => ({value, label: value}))];
  const modelOptions = [{value: "", label: "全部"}, ...models.map(value => ({value, label: value}))];
  return <>
    <div className="cp-box usage-filters">
      {/* 写操作（补录历史）与只读筛选分开：按钮靠右，说明写在标题旁 */}
      <div className="cp-row usage-filters-head">
        <strong>筛选</strong>
        <span className="cp-muted">按范围与模型筛选</span>
        <Button disabled={backfilling || busy} onClick={onBackfill} title="把能确认来源的历史调用补录进来">{backfilling ? "补录中…" : "补录历史"}</Button>
      </div>
      <div className="usage-filter-grid">
        <div className="usage-field">
          <span className="usage-label">从</span>
          <button type="button" className="usage-pick" aria-label="开始日期" aria-haspopup="dialog" onClick={() => setSheet("from")}>
            <span>{range.from || "选择日期"}</span><Icon slot="ui.arrowDown" size={14}/>
          </button>
        </div>
        <div className="usage-field">
          <span className="usage-label">到</span>
          <button type="button" className="usage-pick" aria-label="结束日期" aria-haspopup="dialog" onClick={() => setSheet("to")}>
            <span>{range.to || "选择日期"}</span><Icon slot="ui.arrowDown" size={14}/>
          </button>
        </div>
        <div className="usage-field">
          <span className="usage-label">服务商</span>
          <button type="button" className="usage-pick" aria-label="服务商" aria-haspopup="dialog" onClick={() => setSheet("provider")}>
            <span>{provider || "全部"}</span><Icon slot="ui.arrowDown" size={14}/>
          </button>
        </div>
        <div className="usage-field">
          <span className="usage-label">模型</span>
          <button type="button" className="usage-pick" aria-label="模型" aria-haspopup="dialog" onClick={() => setSheet("model")}>
            <span>{model || "全部"}</span><Icon slot="ui.arrowDown" size={14}/>
          </button>
        </div>
      </div>
    </div>
    {sheet === "from" && <DateSheet title="开始日期" value={range.from} onPick={value => { onRange({...range, from: value}); setSheet(undefined); }} onClose={() => setSheet(undefined)}/>}
    {sheet === "to" && <DateSheet title="结束日期" value={range.to} onPick={value => { onRange({...range, to: value}); setSheet(undefined); }} onClose={() => setSheet(undefined)}/>}
    {sheet === "provider" && <ChoiceSheet title="服务商" value={provider} options={providerOptions} onPick={value => { onProvider(value); onModel(""); }} onClose={() => setSheet(undefined)}/>}
    {sheet === "model" && <ChoiceSheet title="模型" value={model} options={modelOptions} onPick={onModel} onClose={() => setSheet(undefined)}/>}
  </>;
}
