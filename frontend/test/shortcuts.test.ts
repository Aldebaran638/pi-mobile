// 快捷键绑定：解析/格式化/匹配、默认值合并、冲突检测。
import {describe,expect,test} from "vitest";
import {bindingFromEvent,conflicting,defaultBindings,formatBinding,matchShortcut,matches,normalizeBindings,parseBinding} from "../src/domain/shortcuts";

const key=(key:string,mods:Partial<{ctrlKey:boolean;metaKey:boolean;altKey:boolean;shiftKey:boolean}>={})=>({key,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false,...mods});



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

describe("归一化（来自 shortcuts.json 的内容属于信任边界）", () => {
  test("缺省或非对象时回落默认值", () => {
    expect(normalizeBindings(undefined)).toEqual(defaultBindings);
    expect(normalizeBindings(null)).toEqual(defaultBindings);
    expect(normalizeBindings("Alt+K")).toEqual(defaultBindings);
  });

  test("只收已知键与合法绑定串，其余忽略", () => {
    const result=normalizeBindings({togglePlan:"Alt+K",abort:"Hyper+Q",unknown:"Alt+Z",refresh:42});
    expect(result.togglePlan).toBe("Alt+K");
    expect(result.abort).toBe(defaultBindings.abort);
    expect(result.refresh).toBe(defaultBindings.refresh);
    expect(Object.keys(result).sort()).toEqual(Object.keys(defaultBindings).sort());
  });
});

describe("冲突", () => {
  test("两个动作绑同一组合时被报出来（忽略大小写差异）", () => {
    expect(conflicting(defaultBindings)).toEqual([]);
    expect(conflicting({...defaultBindings,togglePlan:"alt+r"})).toEqual(["Alt+R"]);
  });
});
