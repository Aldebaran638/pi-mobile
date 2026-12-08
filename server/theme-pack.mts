import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const ROOT = path.join(import.meta.dirname, "..");
const REFERENCES = [
	["docs/FRONTEND_ARCHITECTURE.md", "docs/FRONTEND_ARCHITECTURE.md"],
	["docs/THEME_PLUGIN_SPEC.md", "docs/THEME_PLUGIN_SPEC.md"],
	["docs/FRONTEND_MODIFICATION_GUIDE.md", "docs/FRONTEND_MODIFICATION_GUIDE.md"],
	["docs/THEME_PACK_AI_PROMPT.md", "AI_PROMPT.md"],
	["docs/THEME_PACK_DELIVERY.md", "DELIVERY.md"],
	["tools/check_architecture.mjs", "check_architecture.mjs"],
	["web/app.js", "reference/app.js"],
	["web/styles.css", "reference/styles.css"],
	...["anthropic", "deepseek", "gemini", "hunyuan", "meta", "minimax", "moonshot", "openai", "qwen", "zhipu"]
		.map(v => [`web/icons/providers/${v}-96.png`, `reference/icons/providers/${v}-96.png`]),
];

// Small, in-memory ZIP (DEFLATE). Only fixed project paths are read; snapshots are data, never executed.
function zip(files: Map<string, Buffer>) {
	const chunks: Buffer[] = [], directory: Buffer[] = [];
	let offset = 0, directorySize = 0;
	for (const [name, plain] of files) {
		const filename = Buffer.from(name), data = deflateRawSync(plain), crc = crc32(plain);
		const local = Buffer.alloc(30), central = Buffer.alloc(46);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x800, 6); // UTF-8 names
		local.writeUInt16LE(8, 8);
		local.writeUInt16LE(33, 12); // 1980-01-01 (valid DOS date)
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(plain.length, 22);
		local.writeUInt16LE(filename.length, 26);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		local.copy(central, 6, 4, 30);
		central.writeUInt32LE(offset, 42);
		chunks.push(local, filename, data);
		directory.push(central, filename);
		offset += local.length + filename.length + data.length;
		directorySize += central.length + filename.length;
	}
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.size, 8);
	end.writeUInt16LE(files.size, 10);
	end.writeUInt32LE(directorySize, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...chunks, ...directory, end]);
}

export function parseThemePackRequest(raw: string) {
	if (Buffer.byteLength(raw) > 256 * 1024) return null;
	try {
		const { mode, theme } = JSON.parse(raw) ?? {};
		if (mode === "new") return { mode: "new" as const };
		if (mode !== "edit" || !theme || typeof theme !== "object" || Array.isArray(theme) ||
			typeof theme.id !== "string" || !theme.id || theme.id.length > 128 ||
			typeof theme.name !== "string" || theme.name.length > 256) return null;
		return { mode: "edit" as const, theme };
	} catch { return null; }
}

type ThemePackRequest = NonNullable<ReturnType<typeof parseThemePackRequest>>;
const packs = new Map<string, { name: string; data: Buffer; expires: number }>();
export async function prepareThemePack(request: ThemePackRequest) {
	const files = new Map(await Promise.all(REFERENCES.map(async ([file, name]) => [name, await readFile(path.join(ROOT, file))] as const)));
	const html = await readFile(path.join(ROOT, "web/index.html"), "utf8");
	const chat = html.match(/<section id="screen-chat"[\s\S]*?<\/section>/)?.[0];
	if (!chat) throw new Error("找不到聊天页源码");
	const add = (name: string, text: string) => files.set(name, Buffer.from(text));
	const edit = request.mode === "edit";
	add("reference/chat.html", chat + "\n");
	add("REQUEST.json", JSON.stringify(edit ? { mode: "edit", baseTheme: request.theme.id, name: request.theme.name } : { mode: "new" }, null, 2) + "\n");
	if (edit) add("theme-source.json", JSON.stringify(request.theme, null, 2) + "\n");
	add("theme.js", `// ${edit ? "编辑基准见 theme-source.json（运动钩子的 source 字段是 JavaScript 源码）" : "修改 ID、名称和设计令牌，按需覆盖其他主题槽位"}。
(() => {
	const plugin = {
		id: "my-custom-theme",
		name: "我的主题",
		tokens: { common: {}, dark: {}, light: {} },
		icons: {},
	};
	const engine = window.PiThemeEngine;
	const result = engine.validate(plugin);
	if (!result.valid) throw new Error(result.errors.join("\\n"));
	engine.register(plugin);
})();
`);
	add("README.md", `# π Mobile · ${edit ? "编辑主题制作包" : "新建主题制作包"}

把 ZIP 交给 AI，先让它阅读 \`AI_PROMPT.md\`、\`REQUEST.json\` 和 \`docs/\`。\`reference/\` 是本次导出的聊天页参考代码，不应作为修改产物。${edit ? "\n\n`theme-source.json` 是所选主题的配置快照（未覆盖的字段默认继承深蓝）；`source` 字段是钩子源码，仅供查看与改写。内置主题的原始定义也在 `reference/app.js`。" : ""}

在解压目录运行：

\`\`\`sh
node check_architecture.mjs reference
node --check theme.js
\`\`\`

架构门禁检查参考前端；主题本身还需载入可信的 \`theme.js\`，使用 \`PiThemeEngine.validate(plugin)\` 并验收深浅模式。不要直接运行未审查的 AI 生成脚本。

**最终只回传一个 UTF-8 \`theme.js\` 文件**，按 \`DELIVERY.md\` 的结构交付。
`);
	const ticket = randomBytes(16).toString("hex");
	const base = edit ? request.theme.id.replace(/[^a-z0-9_-]/gi, "-").slice(0, 48) : "new";
	const name = `pi-theme-${edit ? "edit-" : ""}${base}-${ticket.slice(0, 8)}.zip`;
	const now = Date.now();
	for (const [key, entry] of packs) if (entry.expires <= now) packs.delete(key);
	while (packs.size >= 12) packs.delete(packs.keys().next().value!);
	packs.set(ticket, { name, data: zip(files), expires: now + 5 * 60 * 1000 });
	return { name, ticket };
}
export function getThemePack(ticket: string | null) {
	if (!ticket || !/^[0-9a-f]{32}$/.test(ticket)) return;
	const pack = packs.get(ticket);
	if (pack && pack.expires > Date.now()) return pack;
	packs.delete(ticket);
}
