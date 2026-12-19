// Per-language token rules for the code-block highlighter. Each rule is one left-to-right scan:
// the first group that matches at a position wins, so string and comment rules come first.
import type {TokenKind} from "./highlight";

export type Rule = {flags: string; parts: [TokenKind, string][]};

const jsKeywords = "as|async|await|break|case|catch|class|const|continue|declare|default|delete|do|else|enum|export|extends|finally|for|from|function|get|if|implements|import|in|infer|instanceof|interface|is|keyof|let|namespace|new|of|private|protected|public|readonly|return|satisfies|set|static|super|switch|this|throw|try|type|typeof|var|void|while|yield";

const js: Rule = {
  flags: "g",
  parts: [
    ["comment", "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/"],
    ["string", "`(?:\\\\[\\s\\S]|[^`\\\\])*`|\"(?:\\\\[\\s\\S]|[^\"\\\\\\n])*\"|'(?:\\\\[\\s\\S]|[^'\\\\\\n])*'"],
    ["number", "\\b(?:0[xX][\\da-fA-F]+|0[bB][01]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)n?\\b"],
    ["keyword", `\\b(?:${jsKeywords})\\b`],
    ["literal", "\\b(?:true|false|null|undefined|NaN)\\b"],
    ["function", "\\b[A-Za-z_$][\\w$]*(?=\\s*\\()"],
    ["type", "\\b[A-Z][A-Za-z0-9_$]*\\b"],
    ["property", "\\b[A-Za-z_$][\\w$]*(?=\\s*:(?!:))"],
    ["punct", "[{}()\\[\\];,.<>=+\\-*/%!&|?:~^]+"],
  ],
};

const json: Rule = {
  flags: "g",
  parts: [
    ["property", "\"(?:\\\\[\\s\\S]|[^\"\\\\])*\"(?=\\s*:)"],
    ["string", "\"(?:\\\\[\\s\\S]|[^\"\\\\])*\""],
    ["number", "-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b"],
    ["literal", "\\b(?:true|false|null)\\b"],
    ["punct", "[{}\\[\\],:]"],
  ],
};

const sh: Rule = {
  flags: "g",
  parts: [
    ["string", "\"(?:\\\\[\\s\\S]|[^\"\\\\])*\"|'(?:[^'])*'|`(?:\\\\[\\s\\S]|[^`\\\\])*`"],
    ["comment", "(?:^|\\s)#[^\\n]*"],
    ["number", "\\b\\d+\\b"],
    ["property", "\\$\\{[^}\\n]*\\}|\\$[A-Za-z_][\\w]*"],
    ["keyword", "\\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|return|local|export|unset|set|shift|exit|trap|source|alias|declare)\\b"],
    ["function", "\\b(?:sudo|git|npm|npx|node|deno|bun|ls|cd|cat|grep|rg|sed|awk|cut|sort|head|tail|wc|curl|wget|docker|bash|sh|zsh|python3?|pip|go|cargo|make|systemctl|journalctl|ss|ps|kill|chmod|chown|mkdir|rm|cp|mv|echo|printf|tar|ssh|scp|find|xargs|export|source|tee|touch|ln|which|env|test)\\b"],
    ["punct", "[|&;<>()\\[\\]{}]+"],
  ],
};

const py: Rule = {
  flags: "g",
  parts: [
    ["comment", "#[^\\n]*"],
    ["string", "\"\"\"[\\s\\S]*?\"\"\"|'''[\\s\\S]*?'''|\"(?:\\\\[\\s\\S]|[^\"\\\\\\n])*\"|'(?:\\\\[\\s\\S]|[^'\\\\\\n])*'"],
    ["number", "\\b(?:0[xXbB][\\da-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b"],
    ["keyword", "\\b(?:def|class|return|if|elif|else|for|while|break|continue|pass|import|from|as|try|except|finally|raise|with|lambda|global|nonlocal|assert|yield|async|await|del|in|is|not|and|or)\\b"],
    ["literal", "\\b(?:True|False|None|self|cls)\\b"],
    ["function", "\\b[A-Za-z_]\\w*(?=\\s*\\()"],
    ["type", "\\b[A-Z]\\w*\\b"],
    ["punct", "[{}()\\[\\];,.:=+\\-*/%<>!&|^~@]+"],
  ],
};

const css: Rule = {
  flags: "g",
  parts: [
    ["comment", "\\/\\*[\\s\\S]*?\\*\\/"],
    ["string", "\"(?:\\\\[\\s\\S]|[^\"\\\\])*\"|'(?:\\\\[\\s\\S]|[^'\\\\])*'"],
    ["keyword", "@[\\w-]+"],
    ["number", "#[\\da-fA-F]{3,8}\\b|\\b\\d+(?:\\.\\d+)?(?:px|rem|em|%|vh|vw|dvh|s|ms|deg|fr)?\\b"],
    ["type", "[.#][-a-zA-Z_][\\w-]*|::?[-a-zA-Z]+"],
    ["property", "[-a-zA-Z]+(?=\\s*:)"],
    ["function", "[-a-zA-Z]+(?=\\()"],
    ["punct", "[{};:,>+~()]"],
  ],
};

const html: Rule = {
  flags: "g",
  parts: [
    ["comment", "<!--[\\s\\S]*?-->"],
    ["string", "\"[^\"]*\"|'[^']*'"],
    ["tag", "</?[\\w:-]+|/?>"],
    ["attr", "[\\w:@.-]+(?==)"],
    ["punct", "[=<>/]"],
  ],
};

const md: Rule = {
  flags: "gm",
  parts: [
    ["keyword", "^#{1,6} [^\\n]*"],
    ["comment", "^>[^\\n]*"],
    ["string", "`[^`\\n]*`"],
    ["function", "\\[[^\\]\\n]*\\]\\([^)\\n]*\\)"],
    ["literal", "\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__"],
    ["property", "^\\s*(?:[-*+]|\\d+\\.)\\s"],
    ["punct", "^\\|.*\\|$"],
  ],
};

const diff: Rule = {
  flags: "gm",
  parts: [
    ["comment", "^@@[^\\n]*|^(?:diff|index|new file|---|\\+\\+\\+)[^\\n]*"],
    ["added", "^\\+[^\\n]*"],
    ["removed", "^-[^\\n]*"],
  ],
};

/** Rules by language; a language without a rule renders as plain text. */
export const RULES: Partial<Record<string, Rule>> = {ts: js, json, sh, py, css, html, md, diff};