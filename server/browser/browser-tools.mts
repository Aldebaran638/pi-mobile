// browser.* tool actions over BrowserHost: pages are bound to the calling session by the
// manager; results are standard tool content blocks (text JSON, screenshot as image).
import { Type } from "typebox";
import type { ToolUseAction } from "../agent/pi.mts";
import { browserHost, type BrowserHost } from "./browser.mts";

const URLS = Type.Object({ url: Type.String({ minLength: 1, maxLength: 4096 }), pageId: Type.Optional(Type.String()) }, { additionalProperties: false });
const PAGE = Type.Object({ pageId: Type.Optional(Type.String()) }, { additionalProperties: false });
const REF = Type.Object({ ref: Type.String({ pattern: "^r\\d+$" }), pageId: Type.Optional(Type.String()) }, { additionalProperties: false });

const text = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

/** Build the six browser.* actions for one session (sessionId is captured, never from model input). */
export function browserActions(sessionId: string, host: BrowserHost = browserHost): [string, ToolUseAction][] {
	return [
		["browser.open", {
			description: "Open a URL in this session's tab of the shared host browser (logins are shared across sessions; tabs are not). Creates a tab if pageId is omitted, otherwise navigates that tab. Returns the page id and URL. Use browser.snapshot to read the page.",
			parameters: URLS,
			execute: async (input: any) => {
				const page = await host.open(sessionId, input.url, input.pageId);
				return text({ pageId: page.id, url: page.url, title: page.title });
			},
		}],
		["browser.snapshot", {
			description: "Read the current page: title, URL, visible text (truncated) and up to 120 interactive elements with refs (r1, r2, ...). Refs expire on navigation or a new snapshot. Password values are never included.",
			parameters: PAGE,
			execute: async (input: any) => text(await host.snapshot(sessionId, input.pageId)),
		}],
		["browser.screenshot", {
			description: "Screenshot of this session's current tab as an image. Use only when layout matters; snapshot text is cheaper.",
			parameters: PAGE,
			execute: async (input: any) => {
				const data = await host.screenshot(sessionId, input.pageId);
				return { content: [{ type: "image", data, mimeType: "image/jpeg" }] };
			},
		}],
		["browser.click", {
			description: "Click the element with the given ref from the latest snapshot. Returns a fresh snapshot.",
			parameters: REF,
			execute: async (input: any) => text(await host.click(sessionId, input.ref, input.pageId)),
		}],
		["browser.fill", {
			description: "Replace the text of the input/textarea with the given ref, then return a fresh snapshot. For passwords prefer asking the user to take over.",
			parameters: Type.Object({ ref: REF.properties.ref, text: Type.String({ maxLength: 4096 }), pageId: Type.Optional(Type.String()) }, { additionalProperties: false }),
			execute: async (input: any) => text(await host.fill(sessionId, input.ref, input.text, input.pageId)),
		}],
		["browser.press", {
			description: "Press a key (Enter, Tab, Escape, Backspace, ArrowDown/Up/Left/Right, or a single character). Returns a fresh snapshot.",
			parameters: Type.Object({ key: Type.String({ minLength: 1, maxLength: 32 }), pageId: Type.Optional(Type.String()) }, { additionalProperties: false }),
			execute: async (input: any) => text(await host.press(sessionId, input.key, input.pageId)),
		}],
		["browser.scroll", {
			description: "Scroll the page up or down by pixels (default 600).",
			parameters: Type.Object({ direction: Type.Union([Type.Literal("up"), Type.Literal("down")]), amount: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })), pageId: Type.Optional(Type.String()) }, { additionalProperties: false }),
			execute: async (input: any) => text(await host.scroll(sessionId, input.direction, input.amount ?? 600, input.pageId)),
		}],
		["browser.wait", {
			description: "Wait until the page text contains the given string, or (without text) loading completes. Times out with an error after timeoutMs (default 10000).",
			parameters: Type.Object({ text: Type.Optional(Type.String({ maxLength: 500 })), timeoutMs: Type.Optional(Type.Integer({ minimum: 100, maximum: 30000 })), pageId: Type.Optional(Type.String()) }, { additionalProperties: false }),
			execute: async (input: any) => text(await host.waitFor(sessionId, input.text, input.timeoutMs ?? 10000, input.pageId)),
		}],
		["browser.tabs", {
			description: "List this session's tabs (id, url, title, active) — never other sessions'. With action=activate or close and a pageId, switch or close that tab. action=list only reads.",
			parameters: Type.Object({ action: Type.Union([Type.Literal("list"), Type.Literal("activate"), Type.Literal("close")]), pageId: Type.Optional(Type.String()) }, { additionalProperties: false }),
			execute: async (input: any) => {
				if (input.action === "activate") { host.activateSync(sessionId, input.pageId); return text(host.state(sessionId)); }
				if (input.action === "close") { await host.close(sessionId, input.pageId); return text(host.state(sessionId)); }
				return text(host.list(sessionId));
			},
		}],
	];
}
