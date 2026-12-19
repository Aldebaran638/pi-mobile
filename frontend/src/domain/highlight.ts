// Splits source code into coloured tokens for the chat's code blocks. Rules live in highlightRules.
import {RULES} from "./highlightRules";

export type TokenKind =
  | "plain" | "comment" | "string" | "number" | "keyword" | "literal"
  | "function" | "type" | "property" | "punct" | "tag" | "attr" | "added" | "removed";

export type Token = {text: string; kind: TokenKind};
export type Language = "ts" | "json" | "sh" | "py" | "css" | "html" | "md" | "diff" | "text";

// Highlighting re-scans on every streaming delta; past this size plain text reads fine and the
// per-frame cost is not worth it.
const MAX_LENGTH = 20000;

const aliases: Record<string, Language> = {
  ts: "ts", tsx: "ts", js: "ts", jsx: "ts", mjs: "ts", cjs: "ts", mts: "ts", cts: "ts", typescript: "ts", javascript: "ts",
  json: "json", jsonc: "json", json5: "json",
  sh: "sh", bash: "sh", shell: "sh", zsh: "sh", console: "sh", terminal: "sh",
  py: "py", python: "py", python3: "py",
  css: "css", scss: "css", less: "css",
  html: "html", xml: "html", svg: "html", vue: "html",
  md: "md", markdown: "md", mdx: "md",
  diff: "diff", patch: "diff",
};

/** Maps a fence language tag ("ts", "bash", "text") onto a rule set; unknown tags read as text. */
export function languageOf(name: string | undefined): Language {
  const key = (name ?? "").trim().toLowerCase();
  return aliases[key] ?? "text";
}

const compiled = new Map<Language, RegExp>();
for (const [language, rule] of Object.entries(RULES)) {
  if (!rule) continue;
  const source = rule.parts.map(([kind, pattern]) => `(?<${kind}>${pattern})`).join("|");
  compiled.set(language as Language, new RegExp(source, rule.flags));
}

function kindOf(match: RegExpExecArray): TokenKind {
  for (const [kind, value] of Object.entries(match.groups ?? {})) {
    if (value !== undefined) return kind as TokenKind;
  }
  return "plain";
}

/** Returns tokens whose concatenated text equals the input, so copy and layout stay exact. */
export function highlight(code: string, language: Language): Token[] {
  const scanner = compiled.get(language);
  if (!scanner || code.length > MAX_LENGTH) return [{text: code, kind: "plain"}];
  const tokens: Token[] = [];
  let gap = 0;
  scanner.lastIndex = 0;
  for (let match = scanner.exec(code); match; match = scanner.exec(code)) {
    if (!match[0].length) {
      scanner.lastIndex += 1;
      continue;
    }
    if (match.index > gap) tokens.push({text: code.slice(gap, match.index), kind: "plain"});
    tokens.push({text: match[0], kind: kindOf(match)});
    gap = match.index + match[0].length;
  }
  if (gap < code.length) tokens.push({text: code.slice(gap), kind: "plain"});
  return tokens;
}