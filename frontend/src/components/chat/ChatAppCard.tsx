// 聊天里交付的应用：消息只给一张卡片，点开才在沙箱 iframe 里跑，frame 拿不到 token。
import {useEffect,useState} from "react";
import {api} from "../../store/runtime";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";

/** Every `<app name="…" hash="…" />` marker in a tool result, in order. */
export function appMarkers(text:string):{name:string;hash:string}[] {
	return [...text.matchAll(/<app name="([A-Za-z0-9_-]+)" hash="([a-f0-9]+)" \/>/g)]
		.map(match=>({name:match[1]!,hash:match[2]!}));
}

export function ChatAppCard({name,hash,sessionFile}:{name:string;hash:string;sessionFile:string}) {
	const [url,setUrl]=useState<string|undefined>(undefined);
	const [error,setError]=useState<string|undefined>(undefined);
	useEffect(()=>{
		if(!url)return;
		const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setUrl(undefined);};
		window.addEventListener("keydown",close);
		return ()=>window.removeEventListener("keydown",close);
	},[url]);
	const open=async()=>{
		setError(undefined);
		try{
			const {ticket}=await api.openChatApp(sessionFile,name);
			setUrl(`/api/apps/chat-app?ticket=${encodeURIComponent(ticket)}`);
		}catch(cause){setError(cause instanceof Error?cause.message:"打不开这个应用");}
	};
	return <>
		<div className="chat-app-card">
			<button type="button" className="chat-app-open" onClick={()=>void open()}>
				<Icon slot="ui.doc" size={16}/><span>{name}</span><small className="muted">{hash.slice(0,8)}</small>
			</button>
			{error&&<small role="alert" className="error">{error}</small>}
		</div>
		{url&&<div className="task-app-frame" role="dialog" aria-label="应用">
			<header className="task-app-head"><strong>{name}</strong>
				<IconButton aria-label="关闭应用" onClick={()=>setUrl(undefined)}><Icon slot="ui.x" size={16}/></IconButton>
			</header>
			<iframe className="task-app-view" title={name} src={url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
		</div>}
	</>;
}
