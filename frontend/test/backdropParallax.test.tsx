// 背景视差回归：槽位未激活/系统要求减少动效时零帧零写入；激活后位移只走 CSS 变量、
// 单次大跳跃被压平、每帧步长有上限、无限滚动不越界也不增节点、停稳后 rAF 归零。
// 另测 ChatFlow 挂出的槽位结构，那是主题插件 CSS 依赖的契约。
import {useRef} from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {useBackdropParallax} from "../src/hooks/useBackdropParallax";
import {ChatFlow} from "../src/components/chat/ChatFlow";

beforeEach(()=>{
  // jsdom 不供 matchMedia，真浏览器一律有；这里只扮“允许动效”，单独用例里再揉掉。
  vi.stubGlobal("matchMedia",(query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},onchange:null}));
  vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>setTimeout(()=>fn(performance.now()),16));
  vi.stubGlobal("cancelAnimationFrame",clearTimeout);
  vi.useFakeTimers();
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});

function Harness(){
  const scroller=useRef<HTMLDivElement>(null),backdrop=useRef<HTMLDivElement>(null);
  useBackdropParallax(scroller,backdrop);
  return <><div data-testid="scroller" ref={scroller}/><div data-testid="backdrop" ref={backdrop}/></>;
}
const view=()=>screen.getByTestId("scroller"),layer=()=>screen.getByTestId("backdrop");
const px=(name:string)=>Number.parseFloat(layer().style.getPropertyValue(name));
// 只跑一帧
const frame=()=>act(()=>{vi.advanceTimersByTime(16);});
// 跑到落定
const settle=()=>act(()=>{vi.advanceTimersByTime(4000);});

test("槽位未激活（display:none）时不写变量也不起帧",()=>{
  render(<Harness/>);
  layer().style.display="none";
  view().scrollTop=1200;
  fireEvent.scroll(view());
  settle();
  expect(layer().style.getPropertyValue("--bg-px-near")).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

test("prefers-reduced-motion 下完全静止",()=>{
  vi.stubGlobal("matchMedia",(query:string)=>({matches:true,media:query,addEventListener(){},removeEventListener(){},onchange:null}));  render(<Harness/>);
  view().scrollTop=900;
  fireEvent.scroll(view());
  settle();
  expect(layer().style.getPropertyValue("--bg-px-far")).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

test("滚动只写位移变量：远景慢于近景成景深，且从不回写 scrollTop",()=>{
  render(<Harness/>);
  view().scrollTop=600;
  fireEvent.scroll(view());
  settle();
  expect(view().scrollTop).toBe(600);
  const far=Math.abs(px("--bg-px-far")),near=Math.abs(px("--bg-px-near"));
  expect(far).toBeGreaterThan(0);
  expect(near).toBeGreaterThan(far);
  expect(px("--bg-scroll-glow")).toBeLessThanOrEqual(0.09);
});

test("流式刷屏：每帧位移有上限，再快也只是匀速缓行",()=>{
  render(<Harness/>);
  fireEvent.scroll(view());settle();
  const before=px("--bg-px-near");
  // 20 次各 4000px 的跳跃，tanh 压平后仍攒出约 1360 的目标位移
  for(let index=1;index<=20;index++){view().scrollTop=index*4000;fireEvent.scroll(view());}
  frame();
  expect(Math.abs(px("--bg-px-near")-before)).toBeLessThanOrEqual(11*0.12+0.01);
});

test("无限滚动：位移收在平铺周期内，节点数零增长",()=>{
  render(<Harness/>);
  for(let index=1;index<=300;index++){
    view().scrollTop=index*700;
    fireEvent.scroll(view());
    frame();
  }
  expect(px("--bg-px-far")).toBeGreaterThan(-560);
  expect(px("--bg-px-far")).toBeLessThanOrEqual(0);
  expect(px("--bg-px-near")).toBeGreaterThan(-680);
  expect(px("--bg-px-near")).toBeLessThanOrEqual(0);
  expect(layer().childElementCount).toBe(0);
});

test("停稳后自动休眠，rAF 归零",()=>{
  render(<Harness/>);
  view().scrollTop=1500;
  fireEvent.scroll(view());
  settle();
  expect(vi.getTimerCount()).toBe(0);
});

test("ChatFlow 挂出五层槽位，且排在内容层之前",()=>{
  vi.stubGlobal("ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});
  const {container}=render(<ChatFlow sessionFile="/s.jsonl"/>);
  const slot=container.querySelector(".theme-backdrop");
  expect(slot?.getAttribute("aria-hidden")).toBe("true");
  expect(Array.from(slot?.children??[]).map(node=>node.className)).toEqual(["theme-bg-base","theme-bg-far","theme-bg-near","theme-bg-grain","theme-bg-vignette"]);
  expect(slot?.nextElementSibling?.id).toBe("chat-messages");
});
