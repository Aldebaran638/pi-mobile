// Skill management center: create, edit, import, copy, move, enable/disable, delete and restore.
// Bodies are read through their own action, never mixed into the catalog.
import {useCallback,useMemo,useState} from "react";
import {useRequest} from "../hooks/useRequest";
import {Switch} from "../components/common/Atoms";
import {api} from "../store/runtime";
import type {SkillWritePayload} from "../transport/apiClient";
import {notify} from "../store/stores";
import "./screens.css";
import {Button,Input} from "../components/common/Controls";
import {StatusBadge} from "../components/common/Status";
import {DocumentEditor} from "../components/common/DocumentEditor";
import {DocumentViewer} from "../components/common/DocumentViewer";
import {FormField} from "../components/common/FormField";
import {PageInfo} from "../components/common/PageInfo";

const SCOPE_LABEL:Record<string,string>={user:"个人",project:"项目"};

export default function Skills(){
	// A write changes the files on disk, so the read has to re-run; calling the loader by hand would not.
	const [revision,setRevision]=useState(0);
	const load=useCallback((signal:AbortSignal)=>api.skillCatalog(undefined,signal),[]);
	const {data,error,loading}=useRequest(load,revision);
	const [busy,setBusy]=useState(false);
	const state=useMemo(()=>data,[data]);

	// One active editor: a Skill being edited, or the blank form for a new one.
	const [draft,setDraft]=useState<{name:string;description:string;body:string;hidden:boolean;editing?:boolean}|null>(null);
	// This screen is the personal scope only; project Skills belong to their own session.
	const scope = "user" as const;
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
	const openEditor=async(row:{name:string;description:string;hidden:boolean})=>{
		try{const body=await api.skillBody(scope,row.name,undefined);setDraft({name:row.name,description:row.description,body:body.body,hidden:row.hidden,editing:true});}
		catch(cause){notify(cause instanceof Error?cause.message:"读正文失败");}
	};
	const saveDraft=()=>{
		if(!draft)return;
		const payload={action:"edit" as const,scope,name:draft.name,description:draft.description,body:draft.body,hidden:draft.hidden};
		setDraft(null);
		void act(payload);
	};

	return <section className="screen skill-center">
		<header className="screen-head screen-head-row">
			<h1>Skill 管理</h1>
			<PageInfo label="页面说明" title="个人 Skill">
				<p>这里只管个人 Skill，对所有目录生效。要改某个项目的 Skill，从那个项目的会话进。</p>
				<p>停用不等于删除，删除进回收站，改正文只动 SKILL.md。</p>
			</PageInfo>
		</header>
		{error&&<p role="alert" className="error">{error}</p>}
		{loading&&<p className="muted">正在读取…</p>}
		{state&&<>
			<div className="skill-actions">
				<Button type="button"  disabled={busy} onClick={()=>setDraft({name:"",description:"",body:"",hidden:false,editing:false})}>新建 Skill</Button>
				<Button type="button"  disabled={busy} onClick={()=>setImportRow({name:"",sourceDir:""})}>导入</Button>
			</div>

			{draft&&<div className="skill-form">
				<h2>{draft.editing?"编辑 Skill":"新建 Skill"}</h2>
				<FormField label="名字"><Input aria-label="Skill 名" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></FormField>
				<FormField label="说明"><Input aria-label="说明" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></FormField>
				<label className="skill-check"><Input type="checkbox" aria-label="模型不可自行调用" checked={draft.hidden} onChange={e=>setDraft({...draft,hidden:e.target.checked})}/>模型不可自行调用</label>
				<DocumentEditor title="正文" ariaLabel="Skill 正文" value={draft.body} saving={busy} rows={8}
					onChange={body=>setDraft({...draft,body})} onSave={saveDraft} onCancel={()=>setDraft(null)}/>
			</div>}

			{importRow&&<div className="skill-form">
				<h2>导入 Skill</h2>
				<p className="muted">从一个含 SKILL.md 的目录整体导入，资源和相对路径一并保留。同名会被拒。</p>
				<FormField label="导入成的名字"><Input aria-label="导入名" value={importRow.name} onChange={e=>setImportRow({...importRow,name:e.target.value})}/></FormField>
				<FormField label="来源目录"><Input aria-label="来源目录" placeholder="/path/to/skill" value={importRow.sourceDir} onChange={e=>setImportRow({...importRow,sourceDir:e.target.value})}/></FormField>
				<div className="skill-actions">
					<Button type="button" variant="primary" disabled={busy} onClick={()=>{setImportRow(null);void act({action:"import",scope,name:importRow.name,sourceDir:importRow.sourceDir});}}>导入</Button>
					<Button type="button"  disabled={busy} onClick={()=>setImportRow(null)}>取消</Button>
				</div>
			</div>}

			<div className="skill-group">
				<h2>个人 Skill</h2>
				{state.skills.user.length===0&&<p className="muted">还没有个人 Skill。</p>}
				<ul className="skill-list">
					{state.skills.user.map(row=><li key={`user-${row.name}`}>
						<div className="skill-line">
							<strong>{row.name}</strong>
							{row.hidden&&<StatusBadge tone="muted">不自动调用</StatusBadge>}
							<span className="muted">{row.description}</span>
							<Switch label={`${row.name} 启用`} checked disabled={busy} onChange={next=>void act({action:"enable",scope,name:row.name,enabled:next})}/>
						</div>
						<div className="skill-actions">
							<Button type="button"  disabled={busy} onClick={()=>void openBody({scope,name:row.name})}>读正文</Button>
							<Button type="button"  disabled={busy} onClick={()=>void openEditor({name:row.name,description:row.description,hidden:row.hidden})}>编辑</Button>
							<Button type="button"  disabled={busy} onClick={()=>setCopyRow({fromScope:scope,fromName:row.name,toScope:scope,toName:`${row.name}-copy`})}>复制</Button>
							<Button type="button"  disabled={busy} onClick={()=>void act({action:"trash",scope,name:row.name})}>删除</Button>
						</div>
					</li>)}
				</ul>
			</div>

			<div className="skill-group">
				<h2>已停用</h2>
				{state.disabled.length===0&&<p className="muted">没有停用的 Skill。</p>}
				<ul className="skill-list">
					{state.disabled.map(row=><li key={`d-${row.scope}-${row.name}`}>
						<div className="skill-line"><strong>{row.name}</strong><span className="muted">{SCOPE_LABEL[row.scope]}</span>
							<Switch label={`${row.name} 启用`} checked={false} disabled={busy} onChange={()=>void act({action:"enable",scope:row.scope,name:row.name,enabled:true})}/>
						</div>
					</li>)}
				</ul>
			</div>

			{state.trash.length>0&&<div className="skill-group">
				<h2>回收站</h2>
				<ul className="skill-list">
					{state.trash.map(row=><li key={row.key}>
						<div className="skill-line"><strong>{row.name}</strong><span className="muted">{SCOPE_LABEL[row.scope]} · {new Date(row.at).toLocaleString()}</span></div>
						<div className="skill-actions">
							<Button type="button"  disabled={busy} onClick={()=>void act({action:"restore",key:row.key})}>恢复</Button>
							<Button type="button"  disabled={busy} onClick={()=>void act({action:"drop",key:row.key})}>彻底删除</Button>
						</div>
					</li>)}
				</ul>
			</div>}

			{bodyView&&<div className="skill-form">
				<h2>{bodyView.name} 的正文</h2>
				{bodyView.text===undefined?<p className="muted">正在读取…</p>:<DocumentViewer text={bodyView.text} ariaLabel={`${bodyView.name} 正文`} emptyText="（空）"/>}
				<div className="skill-actions"><Button type="button"  onClick={()=>setBodyView(null)}>关闭</Button></div>
			</div>}

			{copyRow&&<div className="skill-form">
				<h2>复制 Skill</h2>
				<p className="muted">源保留，资源和相对路径一并带过去。</p>
				<FormField label="目标名字"><Input aria-label="目标名字" value={copyRow.toName} onChange={e=>setCopyRow({...copyRow,toName:e.target.value})}/></FormField>
				<div className="skill-actions">
					<Button type="button" variant="primary" disabled={busy} onClick={()=>{setCopyRow(null);void act({action:"copy",fromScope:copyRow.fromScope,fromName:copyRow.fromName,toScope:copyRow.toScope,toName:copyRow.toName});}}>复制</Button>
					<Button type="button"  disabled={busy} onClick={()=>setCopyRow(null)}>取消</Button>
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
