// 底座文档与表单零件回归：字段壳纵向满宽、TextArea 满宽无拖拽角、查看器预览/源码/复制/全屏、
// 编辑器字数行数/预览切换/取消保存/全屏与 visualViewport 避让软键盘。
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {useState} from "react";
import {afterEach, describe, expect, test, vi} from "vitest";
import {DocumentEditor} from "../src/components/common/DocumentEditor";
import {DocumentViewer} from "../src/components/common/DocumentViewer";
import {FormField} from "../src/components/common/FormField";
import {TextArea} from "../src/components/common/TextArea";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("FormField 与 TextArea", () => {
  test("字段壳纵向排列标签、控件、说明；有错误时只显示校验提示", () => {
    const {container, rerender} = render(<FormField label="名字" hint="用来定位 Skill">
      <TextArea aria-label="名字输入" rows={2} value="" onChange={() => {}}/>
    </FormField>);
    const field = container.querySelector(".form-field")!;
    expect(field.tagName).toBe("LABEL");
    expect(field.querySelector(".form-field-label")!.textContent).toBe("名字");
    expect(field.querySelector(".form-field-hint")!.textContent).toBe("用来定位 Skill");
    expect(field.querySelector("textarea.text-area")).toBeTruthy();
    expect(field.querySelector(".form-field-error")).toBeNull();
    rerender(<FormField label="名字" hint="说明" error="名字不能为空"><TextArea aria-label="名字输入" value="" onChange={() => {}}/></FormField>);
    expect(container.querySelector(".form-field-error")?.textContent).toBe("名字不能为空");
    expect(container.querySelector(".form-field-hint")).toBeNull();
  });

  test("TextArea 默认 3 行、满宽样式类、可指定行数并可禁用", () => {
    const ref = {current: null as HTMLTextAreaElement | null};
    const {container, rerender} = render(<TextArea ref={(node) => { ref.current = node; }} aria-label="短文本" value="a" onChange={() => {}}/>);
    const area = container.querySelector("textarea")!;
    expect(area.rows).toBe(3);
    expect(area.classList.contains("text-area")).toBe(true);
    expect(ref.current).toBe(area);
    rerender(<TextArea aria-label="短文本" rows={5} disabled value="a" onChange={() => {}}/>);
    expect(container.querySelector("textarea")!.rows).toBe(5);
    expect(container.querySelector("textarea")!.disabled).toBe(true);
  });
});

describe("DocumentViewer", () => {
  test("预览走 Markdown，切源码显示原文，一键复制有反馈，全屏走底座浮层", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText}});
    const source = "# 标题\n\n正文 **重点**";
    render(<DocumentViewer text={source} title="SKILL.md" sessionFile="/s.jsonl"/>);
    expect(screen.getByText("SKILL.md")).toBeTruthy();
    expect(screen.getByRole("heading", {name: "标题"})).toBeTruthy();
    expect(screen.getByRole("button", {name: "预览"}).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("SKILL.md 源码")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "源码"}));
    expect(screen.getByLabelText("SKILL.md 源码").textContent).toContain("# 标题");
    expect(screen.queryByRole("heading", {name: "标题"})).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "复制"}));
    expect(writeText).toHaveBeenCalledWith(source);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("已复制"));
    fireEvent.click(screen.getByRole("button", {name: "全屏"}));
    expect(document.querySelector(".overlay .term-panel.doc-modal")).toBeTruthy();
    expect(screen.queryByRole("button", {name: "全屏"})).toBeNull();
    expect(screen.getByRole("button", {name: "关闭全屏阅读"})).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "关闭全屏阅读"}));
    expect(document.querySelector(".overlay .doc-modal")).toBeNull();
    expect(screen.getByRole("button", {name: "全屏"})).toBeTruthy();
  });

  test("空文档有明确占位", () => {
    render(<DocumentViewer text="" title="空文档"/>);
    expect(screen.getByText("（空）")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "源码"}));
    expect(screen.getByLabelText("空文档 源码").textContent).toBe("（空）");
  });
});

describe("DocumentEditor", () => {
  const Harness = ({onSave = () => {}, onCancel = () => {}, saving = false}: {onSave?: () => void; onCancel?: () => void; saving?: boolean}) => {
    const [value, setValue] = useState("第一行");
    return <DocumentEditor value={value} onChange={setValue} onSave={onSave} onCancel={onCancel} title="编辑正文" saving={saving}/>;
  };

  test("字数行数随输入更新，预览切换显示 Markdown，保存/取消回调正确", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(<Harness onSave={onSave} onCancel={onCancel}/>);
    const area = screen.getByLabelText("编辑正文 正文") as HTMLTextAreaElement;
    expect(area.value).toBe("第一行");
    expect(screen.getByText("3 字 · 1 行")).toBeTruthy();
    fireEvent.change(area, {target: {value: "# 标题\n第二行\n第三行"}});
    expect(screen.getByText("12 字 · 3 行")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "预览"}));
    expect(screen.getByRole("heading", {name: "标题"})).toBeTruthy();
    expect(screen.queryByLabelText("编辑正文 正文")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "编辑"}));
    fireEvent.click(screen.getByRole("button", {name: "保存"}));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", {name: "取消"}));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test("保存中禁用动作与输入", () => {
    render(<Harness saving/>);
    expect((screen.getByLabelText("编辑正文 正文") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByRole("button", {name: "保存中…"}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", {name: "取消"}) as HTMLButtonElement).disabled).toBe(true);
  });

  test("全屏编辑走 ModalSheet，并按 visualViewport 高度避让软键盘", () => {
    let resize: (() => void) | undefined;
    const viewport = {
      scale: 1, height: 420, offsetTop: 0,
      addEventListener: (event: string, listener: () => void) => { if (event === "resize") resize = listener; },
      removeEventListener: () => {},
    };
    Object.defineProperty(window, "visualViewport", {configurable: true, value: viewport});
    Object.defineProperty(window, "innerHeight", {configurable: true, value: 800});
    const {container} = render(<Harness/>);
    fireEvent.click(screen.getByRole("button", {name: "全屏"}));
    const overlay = document.querySelector(".overlay") as HTMLElement;
    expect(overlay.querySelector(".term-panel.doc-editor-modal")).toBeTruthy();
    expect(overlay.style.height).toBe("420px");
    act(() => { viewport.height = 360; resize?.(); });
    expect(overlay.style.height).toBe("360px");
    expect(container.querySelector(".doc-editor")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "退出全屏编辑"}));
    expect(document.querySelector(".overlay")).toBeNull();
    expect(container.querySelector(".doc-editor")).toBeTruthy();
  });
});
