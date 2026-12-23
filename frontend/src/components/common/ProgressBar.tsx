// 主题化进度条底座：不依赖浏览器原生 progress 元素，颜色与圆角全部读语义令牌。
import "./atoms.css";

export function ProgressBar({value, label, className}:{
  /** 0–100；调用方已知值才渲染，未知状态请用文字表示。 */
  value: number;
  label: string;
  className?: string;
}){
  const clamped = Math.max(0, Math.min(100, value));
  return <div className={`ui-progress${className ? ` ${className}` : ""}`} role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
    <span className="ui-progress-fill" style={{width: `${clamped}%`}}/>
  </div>;
}
