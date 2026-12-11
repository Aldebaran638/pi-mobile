import {useRef} from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {useStickToBottom} from "../src/hooks/useStickToBottom";

let resized:()=>void=()=>{};
beforeEach(()=>{
  vi.stubGlobal("ResizeObserver",class{constructor(update:()=>void){resized=update;} observe(){} disconnect(){}});
  vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>setTimeout(()=>fn(performance.now()),16));vi.stubGlobal("cancelAnimationFrame",clearTimeout);
  vi.useFakeTimers();
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
function Harness(){const scroll=useStickToBottom();return <><div data-testid="scroll" ref={scroll.scroller}><div ref={scroll.inner}/></div><output>{scroll.isStuck?"following":"reading"}</output><button onClick={scroll.jump}>bottom</button><button onClick={scroll.smoothJump}>glide</button></>;}
// 阻尼追底按帧收敛，跑够时间才算落定
const settle=()=>act(()=>{vi.advanceTimersByTime(600);});

test("asynchronous growth and layout shrink pin, user wheel unpins, button repins",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");let height=400;
  Object.defineProperties(el,{scrollHeight:{get:()=>height},clientHeight:{value:200}});
  act(()=>resized());settle();expect(el.scrollTop).toBe(400);
  height=900;act(()=>resized());settle();expect(el.scrollTop).toBe(900);
  height=600;el.scrollTop=90;fireEvent.scroll(el);act(()=>resized());settle();expect(screen.getByText("following")).toBeTruthy();expect(el.scrollTop).toBe(600);
  el.scrollTop=0; // Chromium can apply the entire wheel delta before the passive listener.
  fireEvent.wheel(el,{deltaY:-100});expect(screen.getByText("reading")).toBeTruthy();
  el.scrollTop=70;height=1000;act(()=>resized());expect(el.scrollTop).toBe(70);
  fireEvent.click(screen.getByRole("button",{name:"bottom"}));expect(el.scrollTop).toBe(1000);expect(screen.getByText("following")).toBeTruthy();
});

test("触控板微抖不解除贴底，明确上滑立即解除",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");
  const height=900;
  Object.defineProperties(el,{scrollHeight:{get:()=>height},clientHeight:{value:200}});
  act(()=>resized());settle();expect(el.scrollTop).toBe(height);
  el.scrollTop=899;fireEvent.scroll(el);
  fireEvent.wheel(el,{deltaY:-0.5});
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.wheel(el,{deltaY:-2});
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.wheel(el,{deltaY:-120});
  expect(screen.getByText("reading")).toBeTruthy();
});

// jsdom 没有布局，scrollTop 不会像真实浏览器那样夹在最大滚动量上；夹一下才测得出追底。
function clamped(el:HTMLElement){
  let top=0;
  Object.defineProperty(el,"scrollTop",{configurable:true,get:()=>top,set:(value:number)=>{top=Math.max(0,Math.min(value,el.scrollHeight-el.clientHeight));}});
}

// 回归：AI 流式换行是瞬时整行增高（+30px）。一帧贴平会让上方内容硬跳一行，
// 所以要按帧阻尼追底，并且用户手势一到就停下交还控制权。
test("单帧大增高按帧阻尼追底，滚轮一到就停",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");const box={height:500};
  Object.defineProperties(el,{scrollHeight:{configurable:true,get:()=>box.height},clientHeight:{configurable:true,value:200}});
  clamped(el);
  act(()=>resized());settle();expect(el.scrollTop).toBe(300);
  box.height=530;
  act(()=>resized());
  expect(el.scrollTop).toBe(300);            // 这一帧还没贴平，说明不是一帧硬跳
  act(()=>{vi.advanceTimersByTime(16);});
  const first=el.scrollTop;
  expect(first).toBeGreaterThan(300);
  expect(first).toBeLessThan(330);
  act(()=>{vi.advanceTimersByTime(16);});
  expect(el.scrollTop).toBeGreaterThan(first);
  fireEvent.wheel(el,{deltaY:-120});
  const stopped=el.scrollTop;
  act(()=>{vi.advanceTimersByTime(600);});
  expect(el.scrollTop).toBe(stopped);
  expect(screen.getByText("reading")).toBeTruthy();
});

test("追底途中触摸打断后立即停住",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");const box={height:500};
  Object.defineProperties(el,{scrollHeight:{configurable:true,get:()=>box.height},clientHeight:{configurable:true,value:200}});
  clamped(el);
  act(()=>resized());settle();
  box.height=530;
  act(()=>resized());act(()=>{vi.advanceTimersByTime(16);});
  const midway=el.scrollTop;
  expect(midway).toBeGreaterThan(300);
  fireEvent.touchStart(el,{touches:[{clientY:300}]});
  act(()=>{vi.advanceTimersByTime(600);});
  expect(el.scrollTop).toBe(midway);
});

test("差值只有几像素时同步贴底，保证 π 零延迟",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");const box={height:500};
  Object.defineProperties(el,{scrollHeight:{configurable:true,get:()=>box.height},clientHeight:{configurable:true,value:200}});
  clamped(el);
  act(()=>resized());settle();
  box.height=503;
  act(()=>resized());
  expect(el.scrollTop).toBe(303);
});

test("脱钉态缓动回底，滚轮中途可打断",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");
  Object.defineProperties(el,{scrollHeight:{get:()=>900},clientHeight:{value:200}});
  act(()=>resized());settle();expect(el.scrollTop).toBe(900);
  el.scrollTop=0;fireEvent.wheel(el,{deltaY:-100});
  expect(screen.getByText("reading")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"glide"}));
  expect(screen.getByText("following")).toBeTruthy();
  act(()=>{vi.advanceTimersByTime(80);});
  const midway=el.scrollTop;
  expect(midway).toBeGreaterThan(0);
  expect(midway).toBeLessThan(700);
  fireEvent.wheel(el,{deltaY:-100});
  const stopped=el.scrollTop;
  act(()=>{vi.advanceTimersByTime(600);});
  expect(el.scrollTop).toBe(stopped);
  expect(screen.getByText("reading")).toBeTruthy();
});

let release:(()=>void)|undefined;
function AnchorHarness(){
  const scroll=useStickToBottom();
  const trigger=useRef<HTMLButtonElement>(null);
  return <>
    <div data-testid="scroll" ref={scroll.scroller}><div ref={scroll.inner}/></div>
    <output>{scroll.isStuck?"following":"reading"}</output>
    <button data-testid="trigger" ref={trigger} onClick={()=>{if(trigger.current)release=scroll.holdAnchor(trigger.current);}}>展开过程块</button>
    <button onClick={()=>release?.()}>布局已更新</button>
  </>;
}

test("贴底静止态点开过程块先脱钉，展开动画期间不 pin 抢滚动条",()=>{
  render(<AnchorHarness/>);
  const el=screen.getByTestId("scroll");
  let height=900;
  Object.defineProperties(el,{scrollHeight:{get:()=>height},clientHeight:{value:200}});
  act(()=>resized());settle();
  expect(el.scrollTop).toBe(900);
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.click(screen.getByTestId("trigger"));
  // 展开动画第一帧：高度还没变
  act(()=>{fireEvent.click(screen.getByRole("button",{name:"布局已更新"}));});
  expect(screen.getByText("reading")).toBeTruthy();
  // 动画中内容长高，ResizeObserver 触发也不该把滚动条拽到底
  height=1200;
  act(()=>resized());settle();
  expect(el.scrollTop).toBe(900);
});
