// 灵感池是这个目录自己的一页，不挂在任务面板里：入口在会话菜单，返回回到那个会话。
import {IdeasPanel} from "../components/ideas/IdeasPanel";
import {navigate} from "../store/runtime";
import {Icon} from "../components/common/Icon";
import {IconButton} from "../components/common/IconButton";
import {PageStage} from "../components/layout/PageStage";
import "./screens.css";

export default function Ideas({sessionFile,cwd}:{sessionFile:string;cwd:string}){
	return <PageStage className="ideas-screen">
		<header className="screen-head ideas-head">
			<IconButton aria-label="返回会话" onClick={()=>navigate({screen:"chat",target:{cwd,sessionFile}})}><Icon slot="ui.arrowLeft"/></IconButton>
			<h1>灵感</h1>
		</header>
		<IdeasPanel cwd={cwd} sessionFile={sessionFile} close={()=>navigate({screen:"chat",target:{cwd,sessionFile}})}/>
	</PageStage>;
}
