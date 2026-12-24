// 工具反馈页：顶部总开关（默认关）＋按状态筛选＋逐条采纳/忽略/重开/删除。
// 关了开关，模型既看不到提醒也调不动 feedback.submit；已收到的记录照样留在这里。
import {useCallback,useState} from "react";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import {notify} from "../store/stores";
import {SegmentedControl,Switch} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {StatusBadge,StatusDot,type StatusTone} from "../components/common/Status";
import type {ToolFeedbackItem} from "../domain/apps";
import "./screens.css";
import {PageInfo} from "../components/common/PageInfo";

const STATUS_LABEL:Record<ToolFeedbackItem["status"],string>={open:"待处理",accepted:"已采纳",ignored:"已忽略"};
const STATUS_TONE:Record<ToolFeedbackItem["status"],StatusTone>={open:"warn",accepted:"ok",ignored:"muted"};
const KIND_LABEL:Record<NonNullable<ToolFeedbackItem["kind"]>,string>={ "missing-param":"缺参数","unclear-description":"说明不清","redundant-step":"步骤多余",other:"其他"};

type Filter="all"|ToolFeedbackItem["status"];

export default function Feedback(){
	const [revision,setRevision]=useState(0);
	const load=useCallback((signal:AbortSignal)=>api.toolFeedback(signal),[]);
	const {data,error,loading}=useRequest(load,revision);
	const [filter,setFilter]=useState<Filter>("all");
	const [busy,setBusy]=useState(false);
	const [deleting,setDeleting]=useState<string>();

	// 每次改完重新拉一遍：开关与列表都在同一份回应里，不用猜本地状态。
	const run=async(payload:Parameters<typeof api.toolFeedbackSet>[0])=>{
		setBusy(true);
		try{await api.toolFeedbackSet(payload);setRevision(value=>value+1);}
		catch(cause){notify(cause instanceof Error?cause.message:"操作失败");}
		finally{setBusy(false);}
	};

	const items=data?.items??[];
	const count=(kind:Filter)=>kind==="all"?items.length:items.filter(item=>item.status===kind).length;
	const shown=filter==="all"?items:items.filter(item=>item.status===filter);

	return <section className="screen feedback-page">
		<header className="screen-head screen-head-row">
			<h1>工具反馈</h1>
			<PageInfo label="页面说明" title="工具反馈">
				<p>模型遇到工具缺参数、说明有歧义或白跑一趟时，可以用 feedback.submit 记一条到这里。</p>
				<p>默认关闭；打开后提醒与工具一起生效，关掉后一起撤下，已有记录保留。</p>
			</PageInfo>
		</header>
		{error&&<p role="alert" className="error">{error}</p>}
		{loading&&<p className="muted">正在读取…</p>}
		{data&&<>
			<div className="fb-switch">
				<div className="fb-switch-copy">
					<strong>允许 AI 提交工具反馈</strong>
					<p className="muted">{data.enabled?"已打开：每轮提醒模型，工具表里有 feedback.submit。":"已关闭：模型看不到提醒，也调不动 feedback.submit。"}</p>
				</div>
				<Switch label="允许 AI 提交工具反馈" checked={data.enabled} disabled={busy} onChange={next=>void run({enabled:next})}/>
			</div>
			<SegmentedControl label="按状态筛选" value={filter} onChange={setFilter} options={[
				{value:"all",text:"全部",count:count("all")},
				{value:"open",text:"待处理",count:count("open")},
				{value:"accepted",text:"已采纳",count:count("accepted")},
				{value:"ignored",text:"已忽略",count:count("ignored")},
			]}/>
			{shown.length===0&&<p className="muted">{items.length===0?"还没有反馈。":"这一档暂时没有记录。"}</p>}
			<ul className="fb-list">
				{shown.map(item=><li key={item.id} className={`fb-row${item.status==="open"?"":" is-handled"}`} data-status={item.status}>
					<div className="fb-line">
						<StatusDot tone={STATUS_TONE[item.status]} label={STATUS_LABEL[item.status]}/>
						<p className="fb-text">{item.text}</p>
					</div>
					<div className="fb-meta">
						{item.tool&&<StatusBadge tone="muted">{item.tool}</StatusBadge>}
						{item.kind&&<StatusBadge tone="muted">{KIND_LABEL[item.kind]}</StatusBadge>}
						<StatusBadge tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</StatusBadge>
						<small className="muted">{new Date(item.at).toLocaleString()}</small>
						{item.cwd&&<small className="muted fb-cwd">{item.cwd.split(/[\\/]/).filter(Boolean).at(-1)}</small>}
					</div>
					<div className="fb-actions">
						{item.status==="open"&&<Button disabled={busy} onClick={()=>void run({action:"accept",id:item.id,revision:data.revision})}>采纳</Button>}
						{item.status==="open"&&<Button disabled={busy} onClick={()=>void run({action:"ignore",id:item.id,revision:data.revision})}>忽略</Button>}
						{item.status!=="open"&&<Button disabled={busy} onClick={()=>void run({action:"reopen",id:item.id,revision:data.revision})}>重开</Button>}
						{deleting===item.id
							? <><Button variant="danger" disabled={busy} onClick={()=>{setDeleting(undefined);void run({action:"delete",id:item.id,revision:data.revision});}}>确认删除</Button><Button disabled={busy} onClick={()=>setDeleting(undefined)}>取消</Button></>
							: <Button variant="danger" disabled={busy} onClick={()=>setDeleting(item.id)}>删除</Button>}
					</div>
				</li>)}
			</ul>
		</>}
	</section>;
}
