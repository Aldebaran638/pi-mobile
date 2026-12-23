// 通用可展开卡片行：左侧 3px 状态色条，第一行只放元信息与操作，标题与正文另起满宽行。
// 零业务依赖：任务清单与执行计划共用同一套；展开区固定走 CollapsePanel（0fr↔1fr）。
import type {ReactNode, Ref} from "react";
import {CollapsePanel} from "./Collapse";
import {Icon} from "./Icon";
import {IconButton} from "./IconButton";
import "./atoms.css";

export type CardTone = "active" | "ok" | "warn" | "err" | "muted";

export type CardBadge = {key?: string; icon?: ReactNode; count: number; label: string};

export function ExpandableCardRow({
  tone, leading, id, statusLabel, statusAriaLabel, onStatusClick, title, summary, badges = [], extra,
  expanded, onToggle, toggleLabel,
  menu, menuOpen, menuId, menuAnchorRef, onMenuToggle, menuLabel = "更多操作",
  lazy = true, className, children,
}:{
  tone: CardTone;
  /** 第一行最左的附加控制（例如题库复选框），不参与状态胶囊语义。 */
  leading?: ReactNode;
  id: ReactNode;
  /** 状态胶囊里的文字；不传时只留色点胶囊，避免底座强加文案。 */
  statusLabel?: ReactNode;
  /** 状态胶囊可点时的无障碍名称与提示。 */
  statusAriaLabel?: string;
  onStatusClick?: () => void;
  title: ReactNode;
  summary?: ReactNode;
  badges?: CardBadge[];
  /** 第一行的附加徽章（不折叠计数）。 */
  extra?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  toggleLabel?: string;
  /** 浮层节点由调用方传入（如 overlays/Popover）；这里只负责留 ⋮ 触发位与位置。 */
  menu?: ReactNode;
  menuOpen?: boolean;
  menuId?: string;
  menuAnchorRef?: Ref<HTMLButtonElement>;
  onMenuToggle?: () => void;
  menuLabel?: string;
  lazy?: boolean;
  className?: string;
  children: ReactNode;
}){
  const shown = badges.filter(badge => badge.count > 0);
  const fallbackLabel = typeof id === "string" || typeof id === "number" ? `${expanded ? "收起" : "展开"} ${id}` : expanded ? "收起" : "展开";
  return <article className={`expand-card${className ? ` ${className}` : ""}`} data-tone={tone}>
    <div className="expand-card-meta">
      {leading}
      {onStatusClick
        ? <button type="button" className="expand-card-pill expand-card-status" data-tone={tone} aria-label={statusAriaLabel} title={statusAriaLabel} onClick={onStatusClick}>
          <span className="expand-card-dot" aria-hidden="true"/>
          {statusLabel !== undefined && statusLabel !== null && <span>{statusLabel}</span>}
        </button>
        : <span className="expand-card-pill" data-tone={tone}>
          <span className="expand-card-dot" aria-hidden="true"/>
          {statusLabel !== undefined && statusLabel !== null && <span>{statusLabel}</span>}
        </span>}
      <span className="expand-card-id">{id}</span>
      {shown.length > 0 && <span className="expand-card-badges">
        {shown.map((badge, index) => <span key={badge.key ?? index} className="expand-card-badge" data-kind={badge.key} aria-label={`${badge.label} ${badge.count}`}>
          {badge.icon}<b>{badge.count}</b>
        </span>)}
      </span>}
      {extra}
      <span className="expand-card-actions">
        {onMenuToggle && <IconButton ref={menuAnchorRef} type="button" data-menu-anchor="true"
          aria-label={`${menuLabel} ${typeof id === "string" || typeof id === "number" ? id : ""}`.trim()}
          aria-haspopup="menu" aria-expanded={!!menuOpen} aria-controls={menuOpen ? menuId : undefined}
          onClick={onMenuToggle}><Icon slot="ui.moreV" size={16}/></IconButton>}
        <IconButton type="button" className="expand-card-caret" aria-label={toggleLabel ?? fallbackLabel} aria-expanded={expanded} onClick={onToggle}><Icon slot="ui.arrowDown" size={16}/></IconButton>
      </span>
    </div>
    <button type="button" className="expand-card-toggle" aria-expanded={expanded} onClick={onToggle}>
      <span className="expand-card-title">{title}</span>
    </button>
    {summary !== undefined && summary !== null && <div className="expand-card-summary">{summary}</div>}
    {menu}
    <CollapsePanel open={expanded} lazy={lazy}><div className="expand-card-body">{children}</div></CollapsePanel>
  </article>;
}
