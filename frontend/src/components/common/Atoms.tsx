// 非聊天页的原子件：分段筛选、开关、列表行、指标卡、标签。
// 全部只读既有令牌，"1962 皮肤"只改令牌与直角化，不在这里分叉。
import type {ReactNode} from "react";
import "./atoms.css";

export function SegmentedControl<T extends string>({value, options, onChange, label}:{
  value: T;
  options: {value: T; text: string; count?: number}[];
  onChange: (value: T) => void;
  label?: string;
}){
  return <div className="segmented" role="group" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" className={`segmented-item${option.value === value ? " on" : ""}`}
      aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
      {option.text}{option.count !== undefined && <span className="segmented-count">{option.count}</span>}
    </button>)}
  </div>;
}

export function Switch({checked, onChange, label, disabled}:{checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean}){
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
    className={`switch${checked ? " on" : ""}`} onClick={() => onChange(!checked)}><i/></button>;
}

export function ListRow({title, subtitle, meta, right, onClick, active, className}:{
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}){
  const content = <>
    <span className="list-row-main">
      <span className="list-row-title">{title}</span>
      {subtitle && <span className="list-row-sub">{subtitle}</span>}
    </span>
    {meta && <span className="list-row-meta">{meta}</span>}
    {right && <span className="list-row-right">{right}</span>}
  </>;
  if (!onClick) return <div className={`list-row${active ? " on" : ""}${className ? ` ${className}` : ""}`}>{content}</div>;
  return <button type="button" className={`list-row as-button${active ? " on" : ""}${className ? ` ${className}` : ""}`} onClick={onClick}>{content}</button>;
}

export function KpiGrid({items}:{items: {label: string; value: ReactNode; hint?: ReactNode}[]}){
  return <div className="kpi-grid">{items.map(item => <div className="kpi-card" key={item.label}>
    <span className="kpi-label">{item.label}</span>
    <span className="kpi-value">{item.value}</span>
    {item.hint && <span className="kpi-hint">{item.hint}</span>}
  </div>)}</div>;
}

export function Pill({children, tone = "neutral"}:{children: ReactNode; tone?: "neutral" | "on" | "warn" | "bad"}){
  return <span className={`pill pill-${tone}`}>{children}</span>;
}