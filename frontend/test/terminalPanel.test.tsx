// 终端面板：列表 ↔ 详情滑轨不卸载、信息面板折叠、结束终端二次点击（无 confirm）。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({send:(message:unknown)=>{sent.push(message);return true;},api:{fileUrl:()=>""}}));

const {TerminalPanel}=await import("../src/components/overlays/TerminalPanel");
const {useOverlayStore}=await import("../src/store/stores");

const terminal=(id:string,name:string)=>({id,name,description:"说明",cwd:"/repo",state:"running",commandState:"running",command:"sleep 10",startedAt:1});

beforeEach(()=>{
  sent.length=0;
  useOverlayStore.setState({terminals:[terminal("t1","构建")],terminalId:"t1",terminalText:"hello"});
});
afterEach(cleanup);

const pages=()=>[...document.querySelectorAll(".term-page")].map(page=>page.getAttribute("aria-hidden")??"shown");

describe("终端面板", () => {
  test("直接进详情页时滑到右页，返回只滑回列表、不卸载面板", () => {
    const {getByLabelText}=render(<TerminalPanel close={()=>{}}/>);
    expect(pages()).toEqual(["true","shown"]);
    expect(document.querySelector<HTMLElement>(".term-pages")?.style.transform).toBe("translateX(-50%)");
    expect(getByLabelText("向终端输入指令")).toBeTruthy();
    fireEvent.click(getByLabelText("返回终端列表"));
    expect(document.querySelector("#term-modal")).not.toBeNull();
    expect(useOverlayStore.getState().terminalId).toBeUndefined();
    expect(pages()).toEqual(["shown","true"]);
  });

  test("信息面板默认收起，点图标展开", () => {
    const {getByLabelText}=render(<TerminalPanel close={()=>{}}/>);
    const info=document.querySelector(".tm-info")!;
    expect(info.classList.contains("open")).toBe(false);
    fireEvent.click(getByLabelText("终端信息"));
    expect(info.classList.contains("open")).toBe(true);
    fireEvent.click(getByLabelText("终端信息"));
    expect(info.classList.contains("open")).toBe(false);
  });

  test("结束终端需要二次点击，且不再调用原生 confirm", () => {
    const confirm=vi.fn(()=>true);
    vi.stubGlobal("confirm",confirm);
    const {getByLabelText}=render(<TerminalPanel close={()=>{}}/>);
    const kill=getByLabelText("结束终端");
    fireEvent.click(kill);
    expect(sent.some(message=>(message as {type:string}).type==="terminal-close")).toBe(false);
    expect(document.querySelector(".term-kill")?.classList.contains("armed")).toBe(true);
    fireEvent.click(getByLabelText("再次点击确认结束终端"));
    expect(sent).toContainEqual({type:"terminal-close",id:"t1"});
    expect(useOverlayStore.getState().terminalId).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test("关闭按钮走 close，面板由父层播完退场再卸载", () => {
    const close=vi.fn();
    const {getByLabelText}=render(<TerminalPanel close={close} closing/>);
    expect(document.querySelector("#term-modal")?.classList.contains("closing")).toBe(true);
    fireEvent.click(getByLabelText("关闭终端面板"));
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("返回后可以再选另一个终端，滑回详情", async () => {
    useOverlayStore.setState({terminals:[terminal("t1","构建"),terminal("t2","服务")]});
    const {getByLabelText,getByText}=render(<TerminalPanel close={()=>{}}/>);
    fireEvent.click(getByLabelText("返回终端列表"));
    fireEvent.click(getByText("服务"));
    expect(useOverlayStore.getState().terminalId).toBe("t2");
    await waitFor(()=>expect(pages()).toEqual(["true","shown"]));
    expect(document.querySelector(".term-title")?.textContent).toBe("服务");
  });

  test("带颜色的输出渲染成带色 span，纯文本输出仍是一段 pre 文本", () => {
    useOverlayStore.setState({terminalText:"\u001b[32mok\u001b[0m done"});
    render(<TerminalPanel close={()=>{}}/>);
    const pre=document.querySelector(".tm-body pre")!;
    expect(pre.textContent).toBe("ok done");
    const colored=pre.querySelector("span.a-f2");
    expect(colored?.textContent).toBe("ok");
    expect(pre.textContent).toBe("ok done");
  });
});
