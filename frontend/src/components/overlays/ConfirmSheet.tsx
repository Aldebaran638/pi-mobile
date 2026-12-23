// 结构化确认弹窗底座：只接收 label/value 摘要行 + 最多一行提示，避免在摘要下方复读整段说明书。
import type {ReactNode} from "react";
import {Button} from "../common/Controls";
import {Icon} from "../common/Icon";
import {IconButton} from "../common/IconButton";
import {ModalSheet} from "./ModalSheet";
import "./overlays.css";

export type ConfirmSummaryItem = {label: string; value: ReactNode};

export function ConfirmSheet({open, title, summary, note, error, confirmLabel, cancelLabel = "取消", busy = false, confirmDisabled = false, onClose, onConfirm, className, label}:{
	open: boolean;
	title: string;
	summary: ConfirmSummaryItem[];
	/** 最多一行短提示；长篇说明请删除或移入帮助浮层。 */
	note?: ReactNode;
	error?: string;
	confirmLabel: string;
	cancelLabel?: string;
	busy?: boolean;
	confirmDisabled?: boolean;
	onClose: () => void;
	onConfirm: () => void;
	className?: string;
	label?: string;
}){
	return <ModalSheet open={open} onClose={() => { if (!busy) onClose(); }} className={`confirm-sheet${className ? ` ${className}` : ""}`} label={label ?? title}>
		<header className="confirm-sheet-head">
			<strong>{title}</strong>
			<span className="spacer"/>
			<IconButton aria-label="关闭" disabled={busy} onClick={onClose}><Icon slot="ui.x" size={16}/></IconButton>
		</header>
		<dl className="confirm-summary">
			{summary.map(item => <div className="confirm-summary-row" key={item.label}>
				<dt>{item.label}</dt><dd>{item.value}</dd>
			</div>)}
		</dl>
		{note && <p className="confirm-note">{note}</p>}
		{error && <p className="confirm-error" role="alert">{error}</p>}
		<div className="confirm-actions">
			<Button disabled={busy} onClick={onClose}>{cancelLabel}</Button>
			<Button disabled={busy || confirmDisabled} variant="primary" onClick={onConfirm}>{confirmLabel}</Button>
		</div>
	</ModalSheet>;
}
