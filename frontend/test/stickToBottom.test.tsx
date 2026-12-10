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
function Harness(){const scroll=useStickToBottom();return <><div data-testid="scroll" ref={scroll.scroller}><div ref={scroll.inner}/></div><output>{scroll.isStuck?"following":"reading"}</output><button onClick={scroll.jump}>bottom</button></>;}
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
