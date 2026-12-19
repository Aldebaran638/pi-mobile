// Split a captured system prompt into its source blocks using Pi's own XML section tags.
// Pi renders every system-prompt section as a `<name>` block (the preamble stays untagged leading text),
// so the top-level tags are a deterministic seam: no content matching, no guessing. Two injectable
// sub-blocks are elevated to their own source too: the Mobile task board inside the addendum and each
// project file inside the project context. Every other tag (a skill's internal structure, for example)
// is content of the enclosing source, not a separate source.

export interface PromptSource {
	/** Where this block comes from: preamble, a Pi section name, project:<file>, or a nested source tag. */
	readonly source: string;
	/** The block's text (the source's own markers removed; inner non-source tags kept); the estimate is computed from this. */
	readonly text: string;
}

const OPEN = /^<([a-z][a-z0-9_-]*)([^>]*)>/;
// Sub-blocks that represent separately injectable content and are reported as their own source.
const NESTED_SOURCES = new Set(["task_board", "project_instructions"]);

/** Extract the file's base name from a `path="..."` attribute, or undefined. */
function basePath(attrs: string): string | undefined {
	const match = /path="([^"]+)"/.exec(attrs);
	if (!match) return undefined;
	return match[1].replace(/\\/g, "/").split("/").pop() ?? match[1];
}

/** Index of the matching close for the tag opened at `openIdx`, or -1 when unbalanced. */
function matchClose(text: string, name: string, openIdx: number): number {
	let depth = 1;
	let pos = openIdx + name.length + 1;
	while (pos < text.length) {
		const nextOpen = text.indexOf(`<${name}`, pos);
		const nextClose = text.indexOf(`</${name}>`, pos);
		if (nextClose === -1) return -1;
		if (nextOpen !== -1 && nextOpen < nextClose) { depth++; pos = nextOpen + name.length + 1; }
		else { depth--; if (depth === 0) return nextClose; pos = nextClose + name.length + 3; }
	}
	return -1;
}

/**
 * Split `text` into source blocks. `enclosing` names the source we are inside; untagged runs and
 * non-source tags are attributed to it (top level uses "preamble"), and a source tag recurses as its own.
 */
function splitBlock(text: string, enclosing: string, out: PromptSource[]): void {
	let i = 0;
	let content = "";
	const flush = (): void => {
		if (content.trim()) out.push({ source: enclosing, text: content });
		content = "";
	};
	while (i < text.length) {
		const lt = text.indexOf("<", i);
		if (lt === -1) { content += text.slice(i); break; }
		const match = OPEN.exec(text.slice(lt));
		if (!match) { content += text.slice(i, lt + 1); i = lt + 1; continue; } // a stray '<' is content
		const name = match[1];
		const end = matchClose(text, name, lt);
		if (end === -1) { content += text.slice(i); break; } // unbalanced: keep the remainder as content
		const isSource = enclosing === "preamble" || NESTED_SOURCES.has(name);
		if (!isSource) { content += text.slice(i, end + name.length + 3); i = end + name.length + 3; continue; }
		content += text.slice(i, lt);
		flush();
		const source = name === "project_instructions" ? `project:${basePath(match[2]) ?? "context"}` : name;
		splitBlock(text.slice(lt + match[0].length, end), source, out);
		i = end + name.length + 3;
	}
	flush();
}

/** Split a system prompt into ordered source blocks; the leading untagged text is the preamble. */
export function splitSystemPrompt(text: string): PromptSource[] {
	const out: PromptSource[] = [];
	splitBlock(text, "preamble", out);
	return out;
}
