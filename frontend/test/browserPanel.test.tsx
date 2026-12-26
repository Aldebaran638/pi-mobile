// 浏览器面板：旁观只看，接管按钮点后才发输入；交还按钮恢复 AI 操作提示。
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const sent: unknown[] = [];
vi.mock("../src/store/runtime", () => ({
	send: (message: unknown) => { sent.push(message); return true; },
}));

const { BrowserPanel } = await import("../src/components/browser/BrowserPanel");
const { useAuthStore, useOverlayStore } = await import("../src/store/stores");

function setup(controller: string) {
	useOverlayStore.setState({
		browserPages: [{ id: "p1", url: "http://x.test/", title: "Home", active: true, favicon: "http://x.test/favicon.ico" }, { id: "p2", url: "https://example.com/", title: "Ex", active: false }],
		browserActiveId: "p1",
		browserController: controller,
		browserFrame: "AAAA",
		browserError: undefined,
	});
	return render(<BrowserPanel close={() => {}} />);
}

beforeEach(() => { sent.length = 0; useAuthStore.setState({ connection: "online" }); });
afterEach(() => { cleanup(); useOverlayStore.setState({ browserPages: [], browserFrame: undefined }); });

describe("浏览器面板", () => {
	test("旁观时点画面不发任何输入", () => {
		setup("ai");
		expect(screen.getByLabelText("AI 操作中")).not.toBeNull();
		expect(screen.queryByText(/旁观模式/)).toBeNull();
		fireEvent.pointerDown(screen.getByAltText("浏览器实时画面"));
		expect(sent.filter(m => (m as { type: string }).type === "browser-input")).toEqual([]);
	});
	test("标签只显示不切换（切换交给 AI），带 favicon", () => {
		setup("ai");
		const tab = screen.getByText("Home");
		expect(tab.querySelector("img.browser-tab-icon")).not.toBeNull();
		fireEvent.click(tab);
		expect(sent.filter(m => (m as { type: string }).type === "browser-activate")).toEqual([]);
	});
	test("点接管发 takeover，出现交还与输入条后点画面发 click", () => {
		const view = setup("ai");
		fireEvent.click(screen.getByText("接管"));
		expect(sent).toContainEqual({ type: "browser-takeover" });
		view.unmount();
		setup("client-1");
		expect(screen.getByLabelText("你接管中")).not.toBeNull();
		expect(screen.getByText("交还")).not.toBeNull();
		const img = screen.getByAltText("浏览器实时画面");
		img.getBoundingClientRect = () => ({ x: 0, y: 0, width: 100, height: 50, left: 0, top: 0, right: 100, bottom: 50, toJSON: () => {} }) as never;
		fireEvent.pointerDown(img, { clientX: 25, clientY: 10 });
		expect(sent).toContainEqual({ type: "browser-input", kind: "click", x: 0.25, y: 0.2 });
	});
});
