// 底座卡片行与分区零件回归：元信息与标题分行、计数为 0 不显示、展开走 CollapsePanel，
// 步骤带序号与进度、验收带勾选、变更记录默认单行折叠。
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, test, vi} from "vitest";
import {ExpandableCardRow} from "../src/components/common/ExpandableCardRow";
import {SectionBox, SectionChangeLog} from "../src/components/common/SectionBox";

afterEach(cleanup);

describe("ExpandableCardRow", () => {
  test("第一行只放元信息与操作，标题另起满宽行，0 计数徽章不显示", () => {
    const {container} = render(<ExpandableCardRow tone="active" id="U123" statusLabel="进行中" title="修复长标题挤成竖条"
      badges={[{key: "steps", icon: <svg/>, count: 2, label: "步骤"}, {key: "proof", icon: <svg/>, count: 0, label: "证据"}]}
      expanded={false} onToggle={() => {}}><p>详情正文</p></ExpandableCardRow>);
    const article = container.querySelector("article.expand-card")!;
    expect(article.getAttribute("data-tone")).toBe("active");
    const meta = article.querySelector(".expand-card-meta")!;
    expect(meta.textContent).toContain("进行中");
    expect(meta.textContent).toContain("U123");
    expect(article.querySelector(".expand-card-badge")!.getAttribute("aria-label")).toBe("步骤 2");
    expect(meta.textContent).toContain("2");
    const title = article.querySelector(".expand-card-toggle")!;
    expect(meta.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.textContent).toContain("修复长标题挤成竖条");
    expect(screen.queryByText("详情正文")).toBeNull();
    expect(article.querySelectorAll(".expand-card-badge")).toHaveLength(1);
    expect(article.textContent).not.toContain("证据");
    expect(screen.getByRole("button", {name: "展开 U123"})).toBeTruthy();
  });

  test("状态胶囊可点：带无障碍名称并触发状态切换", () => {
    const onStatus = vi.fn();
    render(<ExpandableCardRow tone="active" id="U7" title="标题" statusAriaLabel="U7 状态：进行中，点按切换" onStatusClick={onStatus}
      expanded={false} onToggle={() => {}}><p>详情</p></ExpandableCardRow>);
    const pill = screen.getByRole("button", {name: "U7 状态：进行中，点按切换"});
    fireEvent.click(pill);
    expect(onStatus).toHaveBeenCalledTimes(1);
  });

  test("展开按钮切换、菜单触发器带锚点与 aria 状态", () => {
    const onToggle = vi.fn();
    const onMenu = vi.fn();
    render(<ExpandableCardRow tone="warn" id="U9" title="长标题" expanded={false} menuOpen={false} menuId="row-menu"
      onToggle={onToggle} onMenuToggle={onMenu}><p>详情</p></ExpandableCardRow>);
    expect(screen.queryByText("详情")).toBeNull();
    const menu = screen.getByRole("button", {name: "更多操作 U9"});
    expect(menu.getAttribute("data-menu-anchor")).toBe("true");
    expect(menu.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(menu);
    expect(onMenu).toHaveBeenCalledTimes(1);
    const toggle = document.querySelector(".expand-card-caret")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".expand-card-toggle")!.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("SectionBox", () => {
  test("三种分区各有语义样式与分区属性，步骤带序号与进度", () => {
    const {container} = render(<>
      <SectionBox kind="overview"><p>需求概述正文</p></SectionBox>
      <SectionBox kind="steps" progress={{done: 1, total: 3}} items={[{key: "a", text: "第一步", detail: "已完成", tone: "ok"}, {key: "b", text: "第二步"}]}/>
      <SectionBox kind="acceptance" items={[{key: "c", text: "可点可按", passed: true}, {key: "d", text: "不溢出"}]}/>
    </>);
    const overview = container.querySelector(".section-overview")!;
    expect(overview.getAttribute("data-section")).toBe("overview");
    expect(overview.textContent).toContain("需求概述正文");
    const steps = container.querySelector(".section-steps")!;
    expect([...steps.querySelectorAll(".section-step-chip")].map(node => node.textContent)).toEqual(["1", "2"]);
    expect(steps.querySelector("li[data-tone=ok]")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("3");
    expect(bar.querySelector("i")!.getAttribute("style")).toContain("33.33");
    const accept = container.querySelector(".section-acceptance")!;
    expect(accept.textContent).toContain("已通过");
    expect(accept.textContent).toContain("未通过");
    expect(accept.querySelectorAll(".section-check-mark .ic")).toHaveLength(1);
  });

  test("变更记录默认折叠为单行，点开才展开内容", () => {
    const {container} = render(<SectionChangeLog count={3}><p>改动一</p></SectionChangeLog>);
    const toggle = screen.getByRole("button", {name: /变更记录/});
    const wrap = container.querySelector(".collapse-wrap")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(wrap.getAttribute("aria-hidden")).toBe("true");
    expect(wrap.classList.contains("open")).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(wrap.getAttribute("aria-hidden")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});
