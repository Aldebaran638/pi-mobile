// 快捷键绑定：解析/格式化/匹配、默认值合并、冲突检测。
import {beforeEach,describe,expect,test} from "vitest";
import {bindingFromEvent,conflicting,defaultBindings,formatBinding,loadBindings,matchShortcut,matches,parseBinding,resetBindings,saveBindings} from "../src/domain/shortcuts";

const key=(key:string,mods:Partial<{ctrlKey:boolean;metaKey:boolean;altKey:boolean;shiftKey:boolean}>={})=>({key,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false,...mods});

beforeEach(()=>{resetBindings();});

describe("解析与格式化", () => {
  test("修饰键 + 主键", () => {
    expect(parseBinding("Ctrl+Shift+Enter")).toEqual({key:"enter",ctrl:true,alt:false,shift:true});
    expect(parseBinding("alt+p")).toEqual({key:"p",ctrl:false,alt:true,shift:false});
    expect(parseBinding("Escape")).toEqual({key:"escape",ctrl:false,alt:false,shift:false});
  });

  test("⌘ 与 Ctrl 归一", () => {
    expect(parseBinding("Cmd+K")).toEqual({key:"k",ctrl:true,alt:false,shift:false});
    expect(parseBinding("Meta+K")?.ctrl).toBe(true);
  });

  test("非法串返回 null", () => {
    expect(parseBinding("")).toBeNull();
    expect(parseBinding("Ctrl")).toBeNull();
    expect(parseBinding("Hyper+X")).toBeNull();
  });

  test("格式化大写主键", () => {
    expect(formatBinding({key:"p",ctrl:false,alt:true,shift:false})).toBe("Alt+P");
    expect(formatBinding({key:"escape",ctrl:false,alt:false,shift:false})).toBe("Escape");
  });
});

describe("匹配", () => {
  test("完全一致才算命中", () => {
    expect(matches(key("Tab",{shiftKey:true}),"Shift+Tab")).toBe(true);
    expect(matches(key("Tab"),"Shift+Tab")).toBe(false);
    expect(matches(key("p",{altKey:true}),"Alt+P")).toBe(true);
    expect(matches(key("p",{altKey:true,ctrlKey:true}),"Alt+P")).toBe(false);
  });

  test("Ctrl 绑定在 Mac 上按 ⌘ 也算", () => {
    expect(matches(key("Enter",{metaKey:true}),"Ctrl+Enter")).toBe(true);
  });

  test("同时命中时取更具体的组合", () => {
    expect(matchShortcut(key("Enter",{ctrlKey:true,shiftKey:true}),defaultBindings,["queueSend","steerSend"])).toBe("steerSend");
    expect(matchShortcut(key("Enter",{ctrlKey:true}),defaultBindings,["queueSend","steerSend"])).toBe("queueSend");
    expect(matchShortcut(key("Enter"),defaultBindings,["queueSend","steerSend"])).toBeUndefined();
  });

  test("只按修饰键本身不产生绑定", () => {
    expect(bindingFromEvent(key("Shift",{shiftKey:true}))).toBeNull();
    expect(bindingFromEvent(key("k",{ctrlKey:true}))).toBe("Ctrl+K");
  });
});

describe("存取", () => {
  test("没存过就是默认值", () => {
    expect(loadBindings()).toEqual(defaultBindings);
  });

  test("只认合法的已存值，其余回落默认", () => {
    saveBindings({...defaultBindings,togglePlan:"Alt+K",abort:"Hyper+Q"});
    const loaded=loadBindings();
    expect(loaded.togglePlan).toBe("Alt+K");
    expect(loaded.abort).toBe(defaultBindings.abort);
  });

  test("恢复默认清掉存储", () => {
    saveBindings({...defaultBindings,refresh:"Alt+Y"});
    expect(loadBindings().refresh).toBe("Alt+Y");
    resetBindings();
    expect(loadBindings().refresh).toBe(defaultBindings.refresh);
  });
});

describe("冲突", () => {
  test("两个动作绑同一组合时被报出来（忽略大小写差异）", () => {
    expect(conflicting(defaultBindings)).toEqual([]);
    expect(conflicting({...defaultBindings,togglePlan:"alt+r"})).toEqual(["Alt+R"]);
  });
});
