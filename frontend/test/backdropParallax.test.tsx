// 背景视差回归：滚动位置直接映射成位移（无阻尼、无 rAF），未激活或减少动效时一个变量都不写，
// 平铺永远收在周期内且不增节点。另测 ChatFlow 挂出的槽位结构，那是主题插件 CSS 依赖的契约。
import {useRef} from "react";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {useBackdropParallax} from "../src/hooks/useBackdropParallax";
import {ChatFlow} from "../src/components/chat/ChatFlow";
import {PageBackdrop} from "../src/components/layout/PageBackdrop";

beforeEach(()=>{
  // jsdom 不供 matchMedia，真浏览器一律有；这里只扮"允许动效"，单独用例里再揉掉。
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
const px=(name:string)=>layer().style.getPropertyValue(name);
const scrollTo=(top:number)=>{view().scrollTop=top;fireEvent.scroll(view());};

test("槽位未激活（display:none）时一个变量都不写",()=>{
  render(<Harness/>);
  layer().style.display="none";
  scrollTo(1200);
  expect(px("--bg-px-near")).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

test("prefers-reduced-motion 下完全静止",()=>{
  vi.stubGlobal("matchMedia",(query:string)=>({matches:true,media:query,addEventListener(){},removeEventListener(){},onchange:null}));
  render(<Harness/>);
  scrollTo(900);
  expect(px("--bg-px-far")).toBe("");
});

test("位移就是滚动位置的直接映射：滚得越多走得越多，且从不回写 scrollTop",()=>{
  render(<Harness/>);
  scrollTo(1000);
  // 1000 × 0.055 = 55，1000 × 0.12 = 120，底层 sin(1000 × 0.0014) × 26
  expect(px("--bg-px-far")).toBe("-55.00px");
  expect(px("--bg-px-near")).toBe("-120.00px");
  expect(px("--bg-px-base")).toBe(`${(Math.sin(1.4)*26).toFixed(2)}px`);
  expect(view().scrollTop).toBe(1000);
  scrollTo(2000);
  expect(px("--bg-px-near")).toBe("-240.00px"); // 两倍滚动 = 两倍位移，没有任何压平
});

test("没有任何 rAF：滚动只写样式，不留待执行的帧回调",()=>{
  render(<Harness/>);
  for(const top of [120,480,1500,900])scrollTo(top);
  expect(vi.getTimerCount()).toBe(0);
});

test("无限滚动：位移收在平铺周期内，节点数零增长",()=>{
  render(<Harness/>);
  for(let index=1;index<=300;index++){
    scrollTo(index*700);
    const far=Number.parseFloat(px("--bg-px-far")),near=Number.parseFloat(px("--bg-px-near"));
    expect(far).toBeGreaterThan(-560);
    expect(far).toBeLessThanOrEqual(0);
    expect(near).toBeGreaterThan(-680);
    expect(near).toBeLessThanOrEqual(0);
  }
  expect(layer().childElementCount).toBe(0);
});

test("壳子的背景幕布挂五层槽位，且排在内容层之前",()=>{
  const {container}=render(<PageBackdrop><div id="chat-messages"/></PageBackdrop>);
  const slot=container.querySelector(".theme-backdrop");
  expect(slot?.getAttribute("aria-hidden")).toBe("true");
  expect(Array.from(slot?.children??[]).map(node=>node.className)).toEqual(["theme-bg-base","theme-bg-far","theme-bg-near","theme-bg-grain","theme-bg-vignette"]);
  expect(slot?.nextElementSibling?.id).toBe("chat-messages");
});

// 幕布上提到壳子之后，聊天区必须还能驱动它：这条用例就是"视差没丢"的回归。
test("聊天区接回壳子的幕布：滚动照样写视差变量",()=>{
  vi.stubGlobal("ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});
  const {container}=render(<PageBackdrop><ChatFlow sessionFile="/s.jsonl"/></PageBackdrop>);
  const slot=container.querySelector(".theme-backdrop") as HTMLElement;
  const scroller=container.querySelector("#chat-messages") as HTMLElement;
  slot.style.display="block";                      // 模拟主题插件激活槽位
  scroller.scrollTop=800;
  fireEvent.scroll(scroller);
  expect(slot.style.getPropertyValue("--bg-px-near")).toBe("-96.00px");
});
