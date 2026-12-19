// 思考强度调节盘：点击刻度真的发出档位，且只显示当前模型支持的档。
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {ThinkPicker,clampLevel,permittedLevels} from "../src/components/composer/ThinkPicker";
import {send} from "../src/store/runtime";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true)}));

// Cockpit 的真实映射：off 不支持，minimal 与 low 都落到上游的 low。
const cockpit={provider:"Cockpit-GPT",id:"gpt-6.3-astra",name:"Astra",reasoning:true,
  thinkingLevelMap:{off:null,minimal:"low",low:"low",medium:"medium",high:"high",xhigh:"xhigh",max:"max"}};
afterEach(()=>{cleanup();vi.clearAllMocks();});

test("每个刻度的点击都按档位名提交",()=>{
  render(<ThinkPicker level="medium" model={cockpit} close={()=>{}}/>);
  for (const [label,level] of [["低","low"],["中","medium"],["高","high"],["极高","xhigh"],["最大","max"]] as const) {
    fireEvent.click(screen.getByRole("button",{name:label}));
    expect(send).toHaveBeenCalledWith({type:"thinking",level});
  }
  expect(screen.queryByRole("button",{name:"关闭"})).toBeNull();
  expect(screen.queryByRole("button",{name:"极低"})).toBeNull();
  expect(permittedLevels(cockpit)).toEqual(["low","medium","high","xhigh","max"]);
  expect(clampLevel("minimal",cockpit)).toBe("low");
  expect(clampLevel("off",cockpit)).toBe("low");
});

test("切换模型时按映射而非相邻刻度选择，隐式同名档也优先",()=>{
  const model={...cockpit,thinkingLevelMap:{off:null,minimal:"high",xhigh:"low",max:"custom"}};
  expect(permittedLevels(model)).toEqual(["low","medium","high","max"]);
  expect(clampLevel("off",model)).toBe("high");
  expect(clampLevel("xhigh",model)).toBe("low");
});

test("模型不支持的档位不出现",()=>{
  render(<ThinkPicker level="high" model={{...cockpit,reasoning:true,thinkingLevelMap:{low:null,minimal:null,medium:null}}} close={()=>{}}/>);
  expect(screen.queryByRole("button",{name:"低"})).toBeNull();
  expect(screen.queryByRole("button",{name:"中"})).toBeNull();
  expect(screen.getByRole("button",{name:"高"})).toBeTruthy();
});

test("拖动滑轨松手时提交落到的档位",()=>{
  render(<ThinkPicker level="medium" model={cockpit} close={()=>{}}/>);
  const track=screen.getByLabelText("思考强度") as HTMLInputElement;
  fireEvent.change(track,{target:{value:"2"}});
  expect(send).not.toHaveBeenCalled();
  fireEvent.pointerUp(track);
  expect(send).toHaveBeenCalledWith({type:"thinking",level:"high"});
});