// 实验室固定顶栏与底栏：顶栏放渠道浮层、三段分区、占用与主题；底栏放实时状态与检查/保存/试跑。
import {useRef, useState} from "react";
import {Button} from "../../components/common/Controls";
import {Icon} from "../../components/common/Icon";
import {Popover} from "../../components/overlays/Popover";
import {StatusDot, type StatusTone} from "../../components/common/Status";
import type {LabTrialPlan} from "../../domain/labTrial";
import {fmtBytes} from "./shared";

export type LabTab = "config" | "runs" | "report";

function Kv({label, children}:{label:string; children:React.ReactNode}){
  return <div className="lab-kv"><span className="lab-kv-label">{label}</span><span className="lab-kv-value">{children}</span></div>;
}

export function LabTopBar({activeTab, onTab, selected, total, batchCount, storageBytes, plan}:{
  activeTab: LabTab;
  onTab: (tab: LabTab) => void;
  selected: number;
  total: number;
  batchCount?: number;
  storageBytes?: number;
  plan?: LabTrialPlan;
}){
  const [providerOpen, setProviderOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const tabs: {key: LabTab; label: string; badge?: string}[] = [
    {key: "config", label: "配置", badge: `${selected}/${total}`},
    {key: "runs", label: "批次", badge: batchCount === undefined ? undefined : String(batchCount)},
    {key: "report", label: "报告"},
  ];
  const provider = plan?.model.provider ?? "intranet";
  return <header className="lab-chrome">
    <div className="lab-brand">
      <span className="lab-brand-name">实验室</span>
      <span className="lab-provider-anchor" ref={anchor}>
        <Button className="lab-provider" data-menu-anchor="true" aria-haspopup="dialog" aria-expanded={providerOpen}
          aria-label={`模型渠道 ${provider}`} onClick={() => setProviderOpen(value => !value)}>
          <StatusDot tone={plan ? "ok" : "muted"}/>
          <span className="lab-provider-label">{provider}</span>
        </Button>
      </span>
    </div>
    <nav className="lab-tabs" role="tablist" aria-label="实验室分区">
      {tabs.map(tab => <Button key={tab.key} role="tab" id={`lab-tab-${tab.key}`} className={`lab-tab${activeTab === tab.key ? " on" : ""}`}
        aria-selected={activeTab === tab.key} aria-controls={activeTab === tab.key ? `lab-view-${tab.key}` : undefined}
        onClick={() => onTab(tab.key)}>
        <span>{tab.label}</span>{tab.badge !== undefined && <span className="lab-tab-count">{tab.badge}</span>}
      </Button>)}
    </nav>
    <div className="lab-top-right">
      <span className="lab-storage" title="实验存储占用">{storageBytes === undefined ? "—" : fmtBytes(storageBytes)}</span>
    </div>
    <Popover open={providerOpen} onClose={() => setProviderOpen(false)} anchorRef={anchor} label="模型渠道" className="lab-popover">
      <Kv label="模型渠道">{`${provider} · 内网`}</Kv>
      <Kv label="当前模型">{plan ? `${plan.model.id} · 思考 ${plan.model.thinking}` : "未就绪"}</Kv>
      <Kv label="执行方式">串行 · 每次独立沙盒</Kv>
    </Popover>
  </header>;
}

export function LabBottomBar({mode, tone, status, busy, online, canCheck, canSave, canTrial, onCheck, onSave, onTrial}:{
  mode: LabTab;
  tone: StatusTone;
  status: string;
  busy: boolean;
  online: boolean;
  canCheck: boolean;
  canSave: boolean;
  canTrial: boolean;
  onCheck: () => void;
  onSave: () => void;
  onTrial: () => void;
}){
  return <footer className="lab-bottombar">
    <div className="lab-bottom-status">
      <StatusDot tone={tone}/>
      <span className="lab-bottom-text" title={status}>{status}</span>
    </div>
    <div className="lab-bottom-actions">
      {mode === "config" && <>
        <Button className="lab-bottom-btn" disabled={!online || busy || !canCheck} onClick={onCheck}>检查</Button>
        <Button className="lab-bottom-btn" variant="primary" disabled={!online || busy || !canSave} onClick={onSave}>保存</Button>
      </>}
      {mode !== "report" && <Button className="lab-bottom-btn lab-bottom-trial" disabled={!online || busy || !canTrial} onClick={onTrial}>
        <Icon slot="ui.play" size={13}/><span>试跑</span>
      </Button>}
    </div>
  </footer>;
}
