import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {PendingDialog} from "../src/components/overlays/PendingDialog";
import {QueueDock} from "../src/components/composer/Popups";
import {bootTheme,hideTheme,restoreThemes,themeEngine} from "../src/theme/themeEngine";
import {clearDraft,readDraft,setDraft,useOverlayStore} from "../src/store/stores";
import {send} from "../src/store/runtime";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true),api:{}}));
afterEach(()=>{cleanup();vi.clearAllMocks();useOverlayStore.setState({dialog:undefined});});
test("question submits multi-select and custom draft to the originating dialog",()=>{
  useOverlayStore.setState({dialog:{type:"ui-question",sessionFile:"/a.jsonl",id:"dlg-1",questionId:"q-1",question:"Pick",multiSelect:true,canDefer:true,options:[{label:"Alpha"},{label:"Beta"}]}});
  render(<PendingDialog/>);
  fireEvent.click(screen.getByRole("button",{name:"Alpha"}));
  fireEvent.click(screen.getByRole("button",{name:"Beta"}));
  fireEvent.click(screen.getByRole("button",{name:"自定义回答"}));
  fireEvent.change(screen.getByRole("textbox",{name:"回答"}),{target:{value:"Plus"}});
  fireEvent.click(screen.getByRole("button",{name:"稍后回答"}));
  expect(send).toHaveBeenCalledWith({type:"ui-question-answer",sessionFile:"/a.jsonl",id:"dlg-1",answer:{status:"deferred",draft:{selectedOptions:[0,1],customAnswer:"Plus",text:"Alpha\nBeta\nPlus"}}});
  expect(screen.queryByRole("dialog")).toBeNull();
});
test("queue renders only in the dock, with steering before follow-up",()=>{
  render(<QueueDock queue={{steering:["steering"],followUp:["follow"]}}/>);
  fireEvent.click(screen.getByRole("button",{name:/2 条排队/}));
  expect(document.querySelector("#queue-pop")?.textContent).toBe("steeringfollow");
});
test("draft and bang mode are isolated per session",()=>{
  setDraft("draft-a",{text:"A",bang:2});setDraft("draft-b",{text:"B"});clearDraft("draft-a");
  expect(readDraft("draft-a")).toEqual({text:"",bang:0,files:[]});expect(readDraft("draft-b").text).toBe("B");
});
test("legacy registration queue works after boot, hidden themes stay hidden until restored",()=>{
  bootTheme();
  const host=window as Window&{PI_THEME_PLUGINS_QUEUE?:unknown[]};
  const entry={id:"queued-probe",name:"Queued"};
  host.PI_THEME_PLUGINS_QUEUE?.push(entry);
  expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(true);
  hideTheme(entry.id);host.PI_THEME_PLUGINS_QUEUE?.push(entry);
  expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(false);
  restoreThemes();expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(true);
});
