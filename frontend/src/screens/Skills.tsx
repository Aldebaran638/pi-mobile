// Skill management center: create, edit, import, copy, move, enable/disable, delete and restore.
// Bodies are read through their own action, never mixed into the catalog.
import {useCallback,useMemo,useState} from "react";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import type {SkillWritePayload} from "../transport/apiClient";
import {notify} from "../store/stores";
import "./screens.css";

const SCOPE_LABEL:Record<string,string>={user:"个人",project:"项目"};

export default function Skills(){
	// A write changes the files on disk, so the read has to re-run; calling the loader by hand would not.
	const [revision,setRevision]=useState(0);
	const load=useCallback((signal:AbortSignal)=>api.skillCatalog(undefined,signal),[]);
	const {data,error,loading}=useRequest(load,revision);
	const [busy,setBusy]=useState(false);
	const state=useMemo(()=>data,[data]);

	// One active editor: a Skill being edited, or the blank form for a new one.
	const [draft,setDraft]=useState<{name:string;description:string;body:string;hidden:boolean}|null>(null);
	const [scope,setScope]=useState<"user"|"project">("user");
	const [bodyView,setBodyView]=useState<{scope:"user"|"project";name:string;text?:string}|null>(null);
	const [importRow,setImportRow]=useState<{name:string;sourceDir:string}|null>(null);
	const [copyRow,setCopyRow]=useState<{fromScope:"user"|"project";fromName:string;toScope:"user"|"project";toName:string}|null>(null);

	const act=async(payload:SkillWritePayload)=>{
		setBusy(true);
		try{await api.skillWrite(payload,undefined);setRevision(v=>v+1);}
		catch(cause){notify(cause instanceof Error?cause.message:"操作失败");}
		finally{setBusy(false);}
	};
	const openBody=async(row:{scope:"user"|"project";name:string})=>{
		setBodyView(row);
		try{const body=await api.skillBody(row.scope,row.name,undefined);setBodyView({...row,text:body.body});}
		catch(cause){notify(cause instanceof Error?cause.message:"读正文失败");}
	};
	const openEditor=async(row:{scope:"user"|"project";name:string;description:string;hidden:boolean})=>{
		try{const body=await api.skillBody(row.scope,row.name,undefined);setScope(row.scope);setDraft({name:row.name,description:row.description,body:body.body,hidden:row.hidden});}
		catch(cause){notify(cause instanceof Error?cause.message:"读正文失败");}
	};

	return <section className="screen skill-center">
		<header className="screen-head">
			<h1>Skill 管理</h1>
			<p>个人与项目 Skill 都在这里。停用不等于删除，删除进回收站，改正文只动 SKILL.md，旁边的资源原封不动。</p>
		</header>
		{error&&<p role="alert" className="error">{error}</p>}
		{loading&&<p className="muted">正在读取…</p>}
		{state&&<>
			<div className="skill-actions">
				<button type="button" className="ui-btn" disabled={busy} onClick={()=>setDraft({name:"",description:"",body:"",hidden:false})}>新建 Skill</button>
				<button type="button" className="ui-btn" disabled={busy} onClick={()=>setImportRow({name:"",sourceDir:""})}>导入</button>
			</div>

			{draft&&<div className="skill-form">
				<h2>新建 Skill</h2>
				<label className="ui-field">作用域
					<select className="ui-input" aria-label="作用域" value={scope} onChange={e=>setScope(e.target.value as "user"|"project")}>
						<option value="user">个人</option><option value="project">项目</option>
					</select>
				</label>
				<label className="ui-field">名字<input className="ui-input" aria-label="Skill 名" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
				<label className="ui-field">说明<input className="ui-input" aria-label="说明" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
				<label className="ui-field">正文<textarea className="ui-input" rows={6} aria-label="正文" value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label>
				<label className="skill-check"><input type="checkbox" aria-label="模型不可自行调用" checked={draft.hidden} onChange={e=>setDraft({...draft,hidden:e.target.checked})}/>模型不可自行调用</label>
				<div className="skill-actions">
					<button type="button" className="ui-btn primary" disabled={busy} onClick={()=>{setDraft(null);void act({action:"edit",scope,name:draft.name,description:draft.description,body:draft.body,hidden:draft.hidden});}}>保存</button>
					<button type="button" className="ui-btn" disabled={busy} onClick={()=>setDraft(null)}>取消</button>
				</div>
			</div>}

			{importRow&&<div className="skill-form">
				<h2>导入 Skill</h2>
				<p className="muted">从一个含 SKILL.md 的目录整体导入，资源和相对路径一并保留。同名会被拒。</p>
				<label className="ui-field">作用域
					<select className="ui-input" aria-label="导入作用域" value={scope} onChange={e=>setScope(e.target.value as "user"|"project")}>
						<option value="user">个人</option><option value="project">项目</option>
					</select>
				</label>
				<label className="ui-field">导入成的名字<input className="ui-input" aria-label="导入名" value={importRow.name} onChange={e=>setImportRow({...importRow,name:e.target.value})}/></label>
				<label className="ui-field">来源目录<input className="ui-input" aria-label="来源目录" placeholder="/path/to/skill" value={importRow.sourceDir} onChange={e=>setImportRow({...importRow,sourceDir:e.target.value})}/></label>
				<div className="skill-actions">
					<button type="button" className="ui-btn primary" disabled={busy} onClick={()=>{setImportRow(null);void act({action:"import",scope,name:importRow.name,sourceDir:importRow.sourceDir});}}>导入</button>
					<button type="button" className="ui-btn" disabled={busy} onClick={()=>setImportRow(null)}>取消</button>
				</div>
			</div>}

			{(["user","project"] as const).map(s=><div key={s} className="skill-group">
				<h2>{SCOPE_LABEL[s]} Skill</h2>
				{state.skills[s].length===0&&<p className="muted">还没有 {SCOPE_LABEL[s]} Skill。</p>}
				<ul className="skill-list">
					{state.skills[s].map(row=><li key={`${s}-${row.name}`}>
						<div className="skill-line">
							<strong>{row.name}</strong>
							{row.hidden&&<span className="skill-badge">不自动调用</span>}
							<span className="muted">{row.description}</span>
						</div>
						<div className="skill-actions">
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>void openBody({scope:s,name:row.name})}>读正文</button>
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>void openEditor({scope:s,name:row.name,description:row.description,hidden:row.hidden})}>编辑</button>
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>setCopyRow({fromScope:s,fromName:row.name,toScope:s,toName:`${row.name}-copy`})}>复制</button>
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>void act({action:"trash",scope:s,name:row.name})}>删除</button>
						</div>
					</li>)}
				</ul>
			</div>)}

			<div className="skill-group">
				<h2>已停用</h2>
				{state.disabled.length===0&&<p className="muted">没有停用的 Skill。</p>}
				<ul className="skill-list">
					{state.disabled.map(row=><li key={`d-${row.scope}-${row.name}`}>
						<div className="skill-line"><strong>{row.name}</strong><span className="muted">{SCOPE_LABEL[row.scope]}</span></div>
						<div className="skill-actions"><button type="button" className="ui-btn" disabled={busy} onClick={()=>void act({action:"enable",scope:row.scope,name:row.name,enabled:true})}>启用</button></div>
					</li>)}
				</ul>
			</div>

			{state.trash.length>0&&<div className="skill-group">
				<h2>回收站</h2>
				<ul className="skill-list">
					{state.trash.map(row=><li key={row.key}>
						<div className="skill-line"><strong>{row.name}</strong><span className="muted">{SCOPE_LABEL[row.scope]} · {new Date(row.at).toLocaleString()}</span></div>
						<div className="skill-actions">
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>void act({action:"restore",key:row.key})}>恢复</button>
							<button type="button" className="ui-btn" disabled={busy} onClick={()=>void act({action:"drop",key:row.key})}>彻底删除</button>
						</div>
					</li>)}
				</ul>
			</div>}

			{bodyView&&<div className="skill-form">
				<h2>{bodyView.name} 的正文</h2>
				{bodyView.text===undefined?<p className="muted">正在读取…</p>:<pre className="skill-body">{bodyView.text||"（空）"}</pre>}
				<div className="skill-actions"><button type="button" className="ui-btn" onClick={()=>setBodyView(null)}>关闭</button></div>
			</div>}

			{copyRow&&<div className="skill-form">
				<h2>复制 Skill</h2>
				<p className="muted">源保留，资源和相对路径一并带过去。</p>
				<label className="ui-field">目标作用域
					<select className="ui-input" aria-label="目标作用域" value={copyRow.toScope} onChange={e=>setCopyRow({...copyRow,toScope:e.target.value as "user"|"project"})}>
						<option value="user">个人</option><option value="project">项目</option>
					</select>
				</label>
				<label className="ui-field">目标名字<input className="ui-input" aria-label="目标名字" value={copyRow.toName} onChange={e=>setCopyRow({...copyRow,toName:e.target.value})}/></label>
				<div className="skill-actions">
					<button type="button" className="ui-btn primary" disabled={busy} onClick={()=>{setCopyRow(null);void act({action:"copy",fromScope:copyRow.fromScope,fromName:copyRow.fromName,toScope:copyRow.toScope,toName:copyRow.toName});}}>复制</button>
					<button type="button" className="ui-btn" disabled={busy} onClick={()=>setCopyRow(null)}>取消</button>
				</div>
			</div>}

			{state.history.length>0&&<div className="skill-group">
				<h2>最近改动</h2>
				<ul className="skill-list">
					{state.history.slice(0,10).map((row,i)=><li key={`${row.at}-${i}`}>
						<div className="skill-line"><strong>{row.name}</strong><span className="muted">{SCOPE_LABEL[row.scope]} · {row.actor} · {new Date(row.at).toLocaleString()}</span></div>
					</li>)}
				</ul>
			</div>}
		</>}
	</section>;
}
