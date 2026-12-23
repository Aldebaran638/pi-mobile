// A batch of foreground questions: move between them, keep per-question drafts, submit once.
import "./batch.css";
import {useLayoutEffect, useRef, useState} from "react";
import type {Dialog, QuestionAnswer} from "../../domain/protocol";
import {batchKey} from "../../store/questionInput";
import {send} from "../../store/runtime";
import {Icon} from "../common/Icon";
import {TextArea} from "../common/TextArea";
import {ModalSheet} from "../overlays/ModalSheet";
import {IconButton} from "../../components/common/IconButton";

type Batch = Extract<Dialog, { type: "ui-batch" }>;
type Draft = { text: string; picked: number[] };
type Saved = { drafts: Draft[]; index: number };

// Drafts and the current question survive a reload; a blocked storage says so instead of failing silently.
function parse(raw: string | null, count: number): Saved | undefined {
	if (!raw) return undefined;
	try {
		const value: unknown = JSON.parse(raw);
		if (!value || typeof value !== "object" || !("drafts" in value) || !("index" in value)) return undefined;
		const { drafts, index } = value as { drafts: unknown; index: unknown };
		if (!Array.isArray(drafts) || drafts.length !== count || !Number.isInteger(index) || typeof index !== "number") return undefined;
		if (!drafts.every((item) => item && typeof item === "object" && "text" in item && "picked" in item
			&& typeof (item as Draft).text === "string" && Array.isArray((item as Draft).picked)
			&& (item as Draft).picked.every((n) => Number.isInteger(n) && n >= 0))) return undefined;
		return { drafts: drafts as Draft[], index: Math.min(Math.max(0, index), count - 1) };
	} catch {
		return undefined;
	}
}

function answerOf(question: Batch["questions"][number], draft: Draft): QuestionAnswer {
	const text = draft.text.trim();
	const options = draft.picked.map((index) => index + 1);
	if (options.length || text)
		return {
			status: "answered",
			answer: [...draft.picked.map((index) => question.options?.[index]?.label ?? ""), text].filter(Boolean).join("\n"),
			...(options.length ? { options } : {}),
			...(text ? { customAnswer: text } : {}),
		};
	return { status: "skipped" };
}

export function BatchQuestions({ dialog, sessionFile }: { dialog: Batch; sessionFile: string }) {
	const key = batchKey(sessionFile, dialog);
	const [saved] = useState(() => {
		try {
			return parse(sessionStorage.getItem(key), dialog.questions.length);
		} catch {
			return undefined;
		}
	});
	const [index, setIndex] = useState(saved?.index ?? 0);
	const [remote] = useState<Draft[]>(() => dialog.questions.map(({draft}) => ({
		text: draft?.customAnswer || draft?.text || "", picked: draft?.selectedOptions ?? [],
	})));
	const [drafts, setDrafts] = useState<Draft[]>(saved?.drafts ?? remote);
	const [conflict, setConflict] = useState(() => !!saved && dialog.questions.some(item => item.draft) &&
		remote.some((item,i) => item.text !== drafts[i]!.text || item.picked.length !== drafts[i]!.picked.length ||
			item.picked.some((value,j) => drafts[i]!.picked[j] !== value)));
	const [notice, setNotice] = useState<string>();
	const answerRef = useRef<HTMLTextAreaElement>(null);
	const persist = (next: Draft[], at: number) => {
		try {
			sessionStorage.setItem(key, JSON.stringify({ drafts: next, index: at }));
			setNotice(undefined);
		} catch {
			setNotice("本机暂存失败，刷新会丢失这批草稿");
		}
	};
	const current = dialog.questions[index]!;
	const draft = drafts[index]!;
	useLayoutEffect(() => {
		const area = answerRef.current;
		if (!area || !area.scrollHeight) return;
		area.style.height = "auto";
		const max = Number.parseFloat(getComputedStyle(area).maxHeight) || 160;
		area.style.height = `${Math.min(area.scrollHeight, max)}px`;
		area.style.overflowY = area.scrollHeight > max + 1 ? "auto" : "hidden";
	}, [draft.text, index]);
	const update = (next: Partial<Draft>) => {
		const copy = drafts.map((item, i) => (i === index ? { ...item, ...next } : item));
		setDrafts(copy);
		persist(copy, index);
	};
	const go = (next: number) => {
		setIndex(next);
		persist(drafts, next);
	};
	const toggle = (option: number) => {
		if (current.multiSelect) update({ picked: draft.picked.includes(option) ? draft.picked.filter((i) => i !== option) : [...draft.picked, option] });
		else update({ picked: [option] });
	};
	const complete = (item: Draft) => !!item.text.trim() || item.picked.length > 0;
	const allAnswered = !conflict && dialog.questions.every((_, i) => complete(drafts[i]!));
	const submit = (skipRest = false) => {
		send({
			type: "ui-batch-answer",
			id: dialog.id,
			sessionFile,
			answers: dialog.questions.map((question, i) =>
				skipRest && !complete(drafts[i]!) ? { status: "skipped" as const } : answerOf(question, drafts[i]!)),
		});
	};
	// Skipping one question only clears its draft; the whole batch is still yours to answer.
	const skip = () => {
		update({ text: "", picked: [] });
		if (index < dialog.questions.length - 1) go(index + 1);
	};
	const defer = () => send({type:"ui-batch-answer", id:dialog.id, sessionFile,
		answers:drafts.map(item=>({status:"deferred",draft:{selectedOptions:item.picked,customAnswer:item.text,text:item.text}}))});
	return <ModalSheet open onClose={() => {}} className="dialog-card" overlayClassName="dialog-overlay" label="批量问题">
		<form onSubmit={(event) => { event.preventDefault(); if (allAnswered) submit(); }}>
			<header className="modal-header">
				<strong>{current.question}</strong><span className="spacer" />
				<small>{index + 1} / {dialog.questions.length}</small>
				{dialog.canDefer && <IconButton type="button" aria-label="暂存并关闭" onClick={defer}><Icon slot="ui.x" /></IconButton>}
			</header>
			<div className="batch-top">
				<IconButton type="button" className="batch-step" disabled={index === 0} aria-label="上一题" onClick={() => go(index - 1)}><Icon slot="ui.arrowLeft" size={16}/></IconButton>
				<div className="batch-dots" role="tablist">
					{dialog.questions.map((question, i) => <button key={question.questionId} type="button" role="tab"
						aria-selected={i === index} aria-label={`第 ${i + 1} 题`} data-done={complete(drafts[i]!) ? "1" : undefined}
						onClick={() => go(i)}>{i+1}{complete(drafts[i]!)?" ✓":""}</button>)}
				</div>
				<IconButton type="button" className="batch-step" disabled={index === dialog.questions.length - 1} aria-label="下一题" onClick={() => go(index + 1)}><Icon slot="ui.arrowRight" size={16}/></IconButton>
			</div>
			{current.options?.map((option, i) => <button key={option.label} type="button" className="ui-btn dialog-opt"
				aria-pressed={draft.picked.includes(i)} onClick={() => toggle(i)}>{option.label}
				{option.description && <small>{option.description}</small>}</button>)}
			<TextArea ref={answerRef} className="batch-answer" rows={1} aria-label="补充回答" placeholder="或输入补充说明…" value={draft.text}
				onChange={(event) => update({ text: event.target.value })} />
			{conflict && <div role="alert">本机草稿与会话暂存不同，当前显示本机草稿。
				<button type="button" className="ui-btn" onClick={()=>setConflict(false)}>保留本机</button>
				<button type="button" className="ui-btn" onClick={()=>{setDrafts(remote);persist(remote,index);setConflict(false);}}>采用会话暂存</button>
			</div>}
			{dialog.canDefer && <button type="button" className="ui-btn" disabled={conflict} onClick={defer}>稍后回答</button>}
			{notice && <small role="alert" className="error">{notice}</small>}
			<div className="page-actions">
				<button className="ui-btn" type="button" onClick={skip}>跳过这题</button>
				<button className="ui-btn" type="button" disabled={conflict} onClick={() => submit(true)}>全部跳过</button>
				<button className="ui-btn primary" disabled={!allAnswered}>提交全部</button>
			</div>
		</form>
	</ModalSheet>;
}
