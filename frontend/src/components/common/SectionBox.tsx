// 语义分区容器：概述、步骤、验收三块，外加默认折叠的变更记录单行提示。
// 底色与描边全部来自主题语义令牌，零业务依赖；供任务清单与执行计划共用。
import {useState, type ReactNode} from "react";
import {CollapsePanel} from "./Collapse";
import {Icon} from "./Icon";
import "./atoms.css";

export type CardTone = "active" | "ok" | "warn" | "err" | "muted";

export type SectionStep = {key?: string; text: ReactNode; detail?: ReactNode; tone?: CardTone};
export type SectionCheck = {key?: string; text: ReactNode; detail?: ReactNode; passed?: boolean};

export type SectionBoxProps =
  | {kind: "overview"; title?: ReactNode; className?: string; children: ReactNode}
  | {kind: "steps"; title?: ReactNode; className?: string; items: SectionStep[]; progress?: {done: number; total: number}}
  | {kind: "acceptance"; title?: ReactNode; className?: string; items: SectionCheck[]};

const defaultTitle = {overview: "需求概述", steps: "执行步骤", acceptance: "验收标准"} as const;

export function SectionBox(props: SectionBoxProps){
  const {kind, className} = props;
  const title = props.title ?? defaultTitle[kind];
  const count = "items" in props ? props.items.length : undefined;
  return <section className={`section-box section-${kind}${className ? ` ${className}` : ""}`} data-section={kind} aria-label={typeof title === "string" ? title : undefined}>
    <header className="section-head">
      <h4>{title}</h4>
      {kind === "steps" && props.progress && <span className="section-count" aria-label={`已完成 ${props.progress.done} / ${props.progress.total}`}>{props.progress.done}/{props.progress.total}</span>}
      {kind !== "steps" && count !== undefined && <span className="section-count">{count}</span>}
    </header>
    {kind === "overview" && <div className="section-body">{props.children}</div>}
    {kind === "steps" && <>
      {props.progress && <div className="section-progress" role="progressbar"
        aria-valuemin={0} aria-valuemax={props.progress.total} aria-valuenow={Math.min(props.progress.done, props.progress.total)}>
        <i style={{width: `${props.progress.total > 0 ? Math.min(100, Math.max(0, props.progress.done / props.progress.total * 100)) : 0}%`}}/>
      </div>}
      <ol className="section-list section-steps">
        {props.items.map((item, index) => <li key={item.key ?? index} data-tone={item.tone}>
          <span className="section-step-chip" aria-hidden="true">{index + 1}</span>
          <div className="section-item-main"><span>{item.text}</span>{item.detail && <small>{item.detail}</small>}</div>
        </li>)}
      </ol>
    </>}
    {kind === "acceptance" && <ul className="section-list section-checks">
      {props.items.map((item, index) => <li key={item.key ?? index} data-passed={item.passed === undefined ? undefined : String(item.passed)}>
        <span className="section-check-mark" aria-hidden="true">{item.passed && <Icon slot="ui.toolOk" size={11}/>}</span>
        <span className="sr-only">{item.passed ? "已通过" : "未通过"}</span>
        <div className="section-item-main"><span>{item.text}</span>{item.detail && <small>{item.detail}</small>}</div>
      </li>)}
    </ul>}
  </section>;
}

/** 默认折叠为一行提示的变更记录；展开走 0fr↔1fr，不把正文顶在首屏。 */
export function SectionChangeLog({count, label = "变更记录", defaultOpen = false, children}:{
  count: number;
  label?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}){
  const [open, setOpen] = useState(defaultOpen);
  return <div className="section-changes">
    <button type="button" className="section-changes-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <Icon slot="ui.arrowRight" size={13} className="section-changes-caret"/>
      <span>{label} · <b>{count}</b></span>
    </button>
    <CollapsePanel open={open} lazy><div className="section-changes-body">{children}</div></CollapsePanel>
  </div>;
}
