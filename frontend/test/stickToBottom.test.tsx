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
test("asynchronous growth and layout shrink pin, user wheel unpins, button repins",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");let height=400;
  Object.defineProperties(el,{scrollHeight:{get:()=>height},clientHeight:{value:200}});
  act(()=>resized());expect(el.scrollTop).toBe(400);
  height=900;act(()=>resized());expect(el.scrollTop).toBe(900);
  height=600;el.scrollTop=90;fireEvent.scroll(el);act(()=>resized());expect(screen.getByText("following")).toBeTruthy();expect(el.scrollTop).toBe(600);
  el.scrollTop=0; // Chromium can apply the entire wheel delta before the passive listener.
  fireEvent.wheel(el,{deltaY:-100});expect(screen.getByText("reading")).toBeTruthy();
  el.scrollTop=70;height=1000;act(()=>resized());expect(el.scrollTop).toBe(70);
  fireEvent.click(screen.getByRole("button",{name:"bottom"}));expect(el.scrollTop).toBe(1000);expect(screen.getByText("following")).toBeTruthy();
});

test("触控板微抖不解除贴底，明确上滑立即解除",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");
  const height=900;
  Object.defineProperties(el,{scrollHeight:{get:()=>height},clientHeight:{value:200}});
  act(()=>resized());expect(el.scrollTop).toBe(900);
  el.scrollTop=899;fireEvent.scroll(el);
  fireEvent.wheel(el,{deltaY:-0.5});
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.wheel(el,{deltaY:-2});
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.wheel(el,{deltaY:-120});
  expect(screen.getByText("reading")).toBeTruthy();
});

test("脱钉态缓动回底，滚轮中途可打断",()=>{
  render(<Harness/>);const el=screen.getByTestId("scroll");
  Object.defineProperties(el,{scrollHeight:{get:()=>900},clientHeight:{value:200}});
  act(()=>resized());expect(el.scrollTop).toBe(900);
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
  act(()=>{vi.advanceTimersByTime(400);});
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
  act(()=>resized());
  expect(el.scrollTop).toBe(900);
  expect(screen.getByText("following")).toBeTruthy();
  fireEvent.click(screen.getByTestId("trigger"));
  // 展开动画第一帧：高度还没变
  act(()=>{fireEvent.click(screen.getByRole("button",{name:"布局已更新"}));});
  expect(screen.getByText("reading")).toBeTruthy();
  // 动画中内容长高，ResizeObserver 触发也不该把滚动条拽到底
  height=1200;
  act(()=>resized());
  expect(el.scrollTop).toBe(900);
});
