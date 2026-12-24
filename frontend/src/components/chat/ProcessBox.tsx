// 过程压缩块：活跃时是"最新 3 行"的定高滚筒。外框高度恒等于可见行的真实高度，
// 新节点只让内部轨道整体上滚一格，块本身不会鼓成 4 行把上方聊天内容顶掉。
import {useLayoutEffect,useRef,useState,type ReactNode} from "react";
import type {FlowNode} from "../../domain/projectFlow";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {SurfaceCard} from "../common/SurfaceCard";

const WINDOW_ROWS=3;
// closed：回合结束收起；drum：自动滚筒；focus：窗口里有卡片被点开，暂停挤出并完整展示；full：用户点开整块
type Mode="closed"|"drum"|"focus"|"full";

export function ProcessBox({children,nodes,id,settled,holdAnchor}:{children:ReactNode[];nodes:FlowNode[];id:string;settled:boolean;holdAnchor:(el:HTMLElement)=>()=>void}){
  const [manual,setManual]=useState<boolean>();
  const [detailOpen,setDetailOpen]=useState(false);
  const open=manual??!settled;
  const mode:Mode=!open?"closed":manual===true?"full":detailOpen?"focus":"drum";
  // 和外层 .flow-node 一起挂载的那批节点继承外壳的入场动画，自己不再叠一层 node-enter；
  // 只有过程块挂载之后追加的节点才播。否则两层位移/透明度相乘，看着前慢后冲。
  const born=useRef(nodes.length);
  const windowRef=useRef<HTMLDivElement>(null),trackRef=useRef<HTMLDivElement>(null);
  const anchor=useRef<(()=>void)|undefined>(undefined);
  useLayoutEffect(()=>{anchor.current?.();anchor.current=undefined;},[manual]);
  useLayoutEffect(()=>{
    const win=windowRef.current,track=trackRef.current;
    if(!win||!track)return;
    const sync=()=>{
      const rows=[...track.children].map(slot=>slot.getBoundingClientRect().height);
      const content=rows.reduce((sum,size)=>sum+size,0);
      const shown=mode==="drum"?rows.slice(-WINDOW_ROWS):rows;
      const height=mode==="closed"?0:shown.reduce((sum,size)=>sum+size,0);
      // 定高裁剪：外框只留底部 height 像素，轨道上移补齐差量；两者都走 CSS 过渡，所以是一格一格的丝滑滚动。
      win.style.height=`${height}px`;
      track.style.transform=`translateY(${Math.min(0,height-content)}px)`;
    };
    // details 的 toggle 事件不冒泡，靠属性变更监听卡片展开/合上，用来暂停挤出
    const details=()=>setDetailOpen(!!win.querySelector('details[open], [data-detail-open="true"]'));
    details();sync();
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(sync);
    observer?.observe(track);
    for(const slot of track.children)observer?.observe(slot);
    const mutations=typeof MutationObserver==="undefined"?undefined:new MutationObserver(details);
    mutations?.observe(win,{subtree:true,attributes:true,attributeFilter:["open","data-detail-open"]});
    return()=>{observer?.disconnect();mutations?.disconnect();};
  },[mode,nodes.length]);
  // .evicted = 不在可见窗口里：滚筒模式是上面被裁掉的旧行，收起态是全部
  const clipped=mode==="drum"?Math.max(0,nodes.length-WINDOW_ROWS):mode==="closed"?nodes.length:0;
  // 还在跑的回合只在「滚筒（自动最新 3 行）」和「整块展开」之间来回：
  // 滚筒点一下看全部，再点一下交还给滚筒。以前这里一律写 manual=false，
  // 于是展开再收起会把还在跑的回合整个关死，再也回不到 3 行窗口。
  // 关起整块只属于收工后的回合 —— 进行中把它关死等于藏掉正在走的进度。
  const nextManual=():boolean|undefined=>settled?!open:mode==="full"?undefined:true;
  // active = 这个回合还在跑：图标动效与主题样式都挂在这个状态上（主题动效槽 processIconRunning）
  return <SurfaceCard className={`process-box${open?" expanded":""}${settled?" done":""}${settled?"":" active"}`} data-mode={mode}>
    <IconButton className="process-toggle" aria-expanded={open} aria-controls={id} aria-label={`过程 · ${nodes.length} 项`} onClick={event=>{
      anchor.current=holdAnchor(event.currentTarget);setManual(nextManual());
    }}><Icon slot="ui.process" size={18}/><span>×{nodes.length}</span></IconButton>
    <div className="process-window" id={id} ref={windowRef}>
      <div className="process-track" ref={trackRef}>{children.map((child,index)=>{
        const evicted=index<clipped;
        const enter=index>=born.current?nodes[index]?.enter:undefined;
        return <div key={nodes[index]?.id} className={`node-slot${evicted?" evicted":""}`} data-enter={enter} inert={!open||evicted} aria-hidden={evicted||undefined}><div className="node-inner">{child}</div></div>;
      })}</div>
    </div>
  </SurfaceCard>;
}