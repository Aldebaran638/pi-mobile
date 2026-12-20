// 后台终端弹层：列表放在可滚动的 .pop-body 里，由托盘的 .tray-body 兜住溢出，终端多了也要能滚到底。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({send:(message:unknown)=>{sent.push(message);return true;},navigate:()=>{},refreshSession:()=>{}}));

const {TerminalPopup}=await import("../src/components/composer/TerminalPopup");
const {useOverlayStore}=await import("../src/store/stores");

afterEach(()=>{cleanup();sent.length=0;});

const many=Array.from({length:12},(_,index)=>({
  id:`t${index}`,
  name:`终端 ${index}`,
  description:`第 ${index} 个`,
  cwd:"/tmp",
  startedAt:1_700_000_000_000,
  state:"open" as const,
  commandState:"idle" as const,
}));

describe("terminal popup",()=>{
  test("the list lives inside the scrolling body, not the clipping wrapper",async()=>{
    useOverlayStore.setState({terminals:many});
    const {container}=render(<TerminalPopup onSelect={()=>{}}/>);
    const body=container.querySelector(".pull-tray .tray-body > .pop-body");
    expect(body).toBeTruthy();
    // Every row is present, not only the ones that happen to fit: the body scrolls.
    expect(body!.querySelectorAll(".term-row")).toHaveLength(12);
    expect(body!.textContent).toContain("新建后台终端");
  });

  test("picking a terminal reports its id and never starts one",async()=>{
    const picked:string[]=[];
    useOverlayStore.setState({terminals:many});
    render(<TerminalPopup onSelect={id=>picked.push(id)}/>);
    fireEvent.click(await screen.findByText("终端 3"));
    expect(picked).toEqual(["t3"]);
    expect(sent.some(message=>(message as {type?:string}).type==="terminal-start")).toBe(false);
  });

  test("it asks for the terminal list once on open",async()=>{
    useOverlayStore.setState({terminals:[]});
    render(<TerminalPopup onSelect={()=>{}}/>);
    await waitFor(()=>expect(sent.filter(message=>(message as {type?:string}).type==="terminals")).toHaveLength(1));
  });
});
