// The Skill page of one session: this project's Skills plus the personal ones, with the real winner
// marked when two share a name. Every action lands in the row's own scope, never in a guessed one.
import {useCallback,useState} from "react";
import type {SessionToolsView} from "../domain/apps";
import {api} from "../store/runtime";
import {notify,useChatStore} from "../store/stores";
import {useRequest} from "../hooks/useRequest";
import {PageStage} from "../components/layout/PageStage";
import "./screens.css";
import {Button} from "../components/common/Controls";
import {DocumentEditor} from "../components/common/DocumentEditor";
import {StatusBadge,StatusDot} from "../components/common/Status";
import {PageInfo} from "../components/common/PageInfo";

const SCOPE_LABEL:Record<string,string>={user:"个人",project:"项目",package:"扩展包",path:"外部"};

export default function SessionSkills({sessionFile}:{sessionFile:string}){
	const [revision,setRevision]=useState(0);
	const load=useCallback((signal:AbortSignal)=>api.sessionTools(sessionFile,signal),[sessionFile]);
	const {data,error,loading}=useRequest<SessionToolsView>(load,revision);
	const [busy,setBusy]=useState(false);
	// One editor at a time, but expanding it must not disturb the rest of the list.
	const [editing,setEditing]=useState<{name:string;file:string;body:string}|undefined>();
	const cwd=useChatStore(s=>s.session?.cwd);

	const skills=data?.skills;
	const act=async(run:()=>Promise<unknown>,success:string)=>{
		setBusy(true);
		try{await run();setRevision(value=>value+1);notify(success);}
		catch(cause){notify(cause instanceof Error?cause.message:"操作失败");}
		finally{setBusy(false);}
	};
	const toggle=(name:string,disabled:boolean,current:string[])=>void act(
		()=>api.sessionSkillDisabled({sessionFile,disabled:disabled?[...current,name]:current.filter(item=>item!==name)}),
		disabled?`已在本会话停用 ${name}`:`已在本会话启用 ${name}`);
	const openEditor=async(name:string,file:string)=>{
		try{const body=await api.sessionSkillRead({sessionFile,name,file});setEditing({name,file,body:body.body});}
		catch(cause){notify(cause instanceof Error?cause.message:"读正文失败");}
	};
	// Two different switches, deliberately separate: one writes a session record, the other moves the
	// project's file so every session in this project stops seeing it.
	const disableInProject=(name:string)=>void act(
		()=>api.skillWrite({action:"enable",scope:"project",name,enabled:false},cwd),
		`已把 ${name} 移出这个项目，该项目的所有会话都不再声明`);
	const save=()=>{ if(!editing)return;
		void act(()=>api.sessionSkillBody({sessionFile,name:editing.name,file:editing.file,body:editing.body}),
			`已写回 ${editing.name} 的正文，所有会话共用`).then(()=>setEditing(undefined)); };
	const remove=(name:string,file:string)=>void act(()=>api.sessionSkillTrash({sessionFile,name,file}),`已把 ${name} 移进回收站`);

	// Same reading column as every other screen: without the page wrapper the heading hugs the edge.
	return <PageStage className="session-skills">
		<header className="screen-head screen-head-row">
			<h1>这个会话的 Skill</h1>
			<PageInfo label="页面说明" title="这个会话的 Skill">
				<p>「本会话停用」只改这个对话；「在项目里停用」把这个项目里的 Skill 移出去，该项目所有会话都不再声明，可恢复。</p>
				<p>同名时项目那行生效。</p>
			</PageInfo>
		</header>
		{error&&<p role="alert" className="error">{error}</p>}
		{loading&&<p className="muted">正在读取…</p>}
		{skills&&<>
			{skills.skills.length===0&&<p className="muted">这个会话还没有发现 Skill。</p>}
			<ul className="skill-list">
				{skills.skills.map(skill=>{
					const disabled=!!skill.disabled;
					// A covered row stays listed but steps back: it is real, it is simply not the one that loads.
					return <li key={skill.filePath} className={skill.coveredBy?"is-covered":undefined}>
						<div className="skill-line">
							<StatusDot tone={disabled?"muted":"ok"} label={disabled?"本会话已停用":"已启用"}/>
							<strong>{skill.name}</strong>
							<span className="skill-scope">{SCOPE_LABEL[skill.scope]??skill.scope}</span>
							{skill.coveredBy&&<StatusBadge tone="warn">被同名覆盖</StatusBadge>}
							{!!skill.covers?.length&&<StatusBadge tone="active">覆盖 {skill.covers.length} 个同名</StatusBadge>}
							{disabled&&<StatusBadge tone="muted">本会话已停用</StatusBadge>}
						</div>
						<p className="muted skill-desc">{skill.description}</p>
						{skill.coveredBy&&<p className="muted skill-path">生效的是同名的{skill.coveredBy.includes("/.pi/skills/")?"项目":"个人"} Skill</p>}
						{skill.attachments.map(group=><p key={group.folder} className="muted skill-path">{group.folder}：{group.files.join("、")}</p>)}
						<div className="skill-actions">
							<Button type="button"  disabled={busy} onClick={()=>void openEditor(skill.name,skill.filePath)}>改正文</Button>
							<Button type="button"  disabled={busy} title="只影响当前会话"
								onClick={()=>toggle(skill.name,!disabled,skills.disabled)}>{disabled?"本会话启用":"本会话停用"}</Button>
							{skill.scope==="project"&&<Button type="button"  disabled={busy} title="移出这个项目，该项目所有会话都不再声明"
								onClick={()=>disableInProject(skill.name)}>在项目里停用</Button>}
							<Button type="button"  disabled={busy||skill.scope==="package"||skill.scope==="path"} onClick={()=>remove(skill.name,skill.filePath)}>删除</Button>
						</div>
						{editing?.file===skill.filePath&&<div className="skill-editor">
							<p className="muted">所有会话共用这个文件；保存后其他会话也读到新正文。</p>
							<DocumentEditor title="正文" ariaLabel="Skill 正文" value={editing.body} saving={busy} rows={10}
								onChange={body=>setEditing({...editing,body})} onSave={save} onCancel={()=>setEditing(undefined)}/>
						</div>}
					</li>;
				})}
			</ul>
		</>}
	</PageStage>;
}