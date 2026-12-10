// 队列 dock 回归：气泡只在点开后出现，点外面收起。
// interaction.test.tsx 只断言了顺序，这里补交互。
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,test} from "vitest";
import {QueueDock} from "../src/components/composer/Popups";

afterEach(cleanup);

describe("队列 dock",()=>{
  test("折叠时只显示计数和首条内容",()=>{
    render(<QueueDock queue={{steering:["转向这条"],followUp:["跟进那条"]}}/>);
    const pill=screen.getByRole("button",{name:/2 条排队/});
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pill.textContent).toContain("转向这条");
    expect(document.querySelector("#queue-pop")?.hasAttribute("hidden")).toBe(true);
  });
  test("点开后转向在跟进之前列出，点外面收起",()=>{
    render(<QueueDock queue={{steering:["转向这条"],followUp:["跟进那条"]}}/>);
    const pill=screen.getByRole("button",{name:/2 条排队/});
    fireEvent.click(pill);
    const pop=document.querySelector("#queue-pop")!;
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(pop.hasAttribute("hidden")).toBe(false);
    expect(pop.textContent).toBe("转向这条跟进那条");
    fireEvent.pointerDown(document.body);
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pop.hasAttribute("hidden")).toBe(true);
  });
});