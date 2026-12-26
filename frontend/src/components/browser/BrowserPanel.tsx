// Shared host browser preview: low-frame live view, explicit takeover before any input.
import {useEffect, useRef, useState, type FormEvent, type PointerEvent, type WheelEvent} from "react";
import {createPortal} from "react-dom";
import {send} from "../../store/runtime";
import {useAuthStore, useOverlayStore} from "../../store/stores";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {ModalSheet} from "../overlays/ModalSheet";
import "./browser.css";

export function BrowserPanel({close, closing}: {close: () => void; closing?: boolean}) {
	const pages = useOverlayStore(s => s.browserPages);
	const activeId = useOverlayStore(s => s.browserActiveId);
	const controller = useOverlayStore(s => s.browserController);
	const frame = useOverlayStore(s => s.browserFrame);
	const error = useOverlayStore(s => s.browserError);
	const online = useAuthStore(s => s.connection === "online");
	const height = useVisualViewport();
	const [text, setText] = useState("");
	const [wide, setWide] = useState(false);
	const taken = controller !== "ai";
	const lastWheel = useRef(0);

	useEffect(() => {
		send({type: "browsers"});
		send({type: "browser-subscribe"});
		return () => { send({type: "browser-unsubscribe"}); };
	}, []);

	const point = (event: PointerEvent<HTMLImageElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		return {x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height};
	};
	const onTap = (event: PointerEvent<HTMLImageElement>) => {
		if (!taken || !online) return;
		const {x, y} = point(event);
		send({type: "browser-input", kind: "click", x, y});
	};
	const onWheel = (event: WheelEvent<HTMLImageElement>) => {
		if (!taken || !online) return;
		const now = Date.now();
		if (now - lastWheel.current < 120) return;
		lastWheel.current = now;
		send({type: "browser-input", kind: "wheel", dy: Math.sign(event.deltaY)});
	};
	const submitText = (event: FormEvent) => {
		event.preventDefault();
		if (!taken || !text) return;
		send({type: "browser-input", kind: "text", text});
		setText("");
	};
	const active = pages.find(p => p.id === activeId) ?? pages[0];

	return createPortal(<ModalSheet open closing={closing} onClose={close} id="browser-modal" style={{height}} overlayClassName="term-overlay" label="浏览器">
		<header className="modal-header">
			<Icon slot="ui.network" size={18}/>
			<span className="term-title">浏览器</span>
			<span className={`browser-owner${taken ? " human" : ""}`}>{taken ? "你接管中" : "AI 操作中"}</span>
			<span className="spacer"/>
			{taken
				? <button className="ui-btn primary" type="button" onClick={() => send({type: "browser-release"})}>交还 AI</button>
				: <button className="ui-btn primary" type="button" disabled={!online} onClick={() => send({type: "browser-takeover"})}>接管</button>}
			<IconButton aria-label="关闭浏览器面板" title="关闭" onClick={close}><Icon slot="ui.x"/></IconButton>
		</header>
		{pages.length > 1 && <div className="browser-tabs" role="tablist" aria-label="标签页">
			{pages.map(p => <button key={p.id} type="button" role="tab" aria-selected={p.id === (active?.id)} className={`browser-tab${p.id === active?.id ? " on" : ""}`}
				disabled={!taken} title={p.url}
				onClick={() => send({type: "browser-activate", id: p.id})}>{p.title || p.url}</button>)}
		</div>}
		<div className="browser-url" title={active?.url}>{active?.url ?? "还没有打开的网页，让 AI 用 browser.open 打开"}</div>
		{error && <p className="browser-error" role="alert">{error}</p>}
		<div className={`browser-stage${wide ? " wide" : ""}${taken ? " controlled" : ""}`}>
			{frame
				? <img className="browser-frame" src={`data:image/jpeg;base64,${frame}`} alt="浏览器实时画面"
					onPointerDown={onTap} onWheel={onWheel} onDoubleClick={() => setWide(v => !v)} draggable={false}/>
				: <p className="browser-empty">{online ? "等待第一帧画面…" : "连接中断，等待重新连接"}</p>}
		</div>
		{taken && <form className="browser-input-bar" onSubmit={submitText}>
			<input className="ui-input" aria-label="向网页输入文字" placeholder="输入文字后回车" value={text} onChange={e => setText(e.target.value)}/>
			<button className="ui-btn" type="button" onClick={() => send({type: "browser-input", kind: "key", key: "Enter"})}>Enter</button>
			<button className="ui-btn primary" type="submit">输入</button>
		</form>}
		{!taken && <p className="browser-hint">旁观模式：点画面不会操作网页。需要登录时点右上角接管。</p>}
	</ModalSheet>, document.body);
}
