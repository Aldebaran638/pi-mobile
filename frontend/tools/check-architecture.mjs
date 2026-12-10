import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../src");
const failures = [];
let heads = 0;
const fail = (file, message) => failures.push(`${path.relative(root, file)}: ${message}`);
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? files(file) : [file];
  });
}
for (const file of files(root)) {
  const source = fs.readFileSync(file, "utf8");
  if (/\.(tsx?|css)$/.test(file) && !file.endsWith(".d.ts") && source.trimEnd().split(/\r?\n/).length > 300) fail(file, "exceeds 300 lines");
  if (file.endsWith(".css")) {
    try {
      const css = postcss.parse(source, { from: file });
      css.walkDecls(node => {
        if (!file.endsWith("/tokens.css") && /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab)\(/i.test(node.value)) fail(file, `${node.source.start.line}: use design tokens instead of raw colors`);
        if (node.prop === "scroll-behavior" && node.value === "smooth") fail(file, `${node.source.start.line}: automatic scrolling must be instant`);
        if (node.prop === "position" && node.value === "sticky" && !node.parent.selector?.includes("#sticky-head")) fail(file, `${node.source.start.line}: only #sticky-head can own sticky titles`);
      });
      css.walkRules(rule => {
        if (!/:hover\b/.test(rule.selector)) return;
        for (let node = rule.parent; node; node = node.parent) {
          if (node.type === "atrule" && node.name === "media" && /\(\s*hover:\s*hover\s*\)/.test(node.params)) return;
        }
        fail(file, `${rule.source.start.line}: hover requires a hover-capable media query`);
      });
    } catch (error) { fail(file, error.message); }
  }
  if (!/\.tsx?$/.test(file)) continue;
  if (!file.endsWith("/useStickToBottom.ts") && /\.scrollTop\s*(?:\+|-)?=(?!=)/.test(source)) fail(file, "scroll writes must go through useStickToBottom");
  if (/\.(?:innerHTML|outerHTML)\s*=|dangerouslySetInnerHTML/.test(source)) fail(file, "raw HTML writes are forbidden");
  if (/\/(?:components|screens)\//.test(file) && /\bfetch\s*\(|\bws\.send\s*\(/.test(source)) fail(file, "UI must use store/transport commands");
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) fail(file, "explicit any is forbidden");
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = node.attributes.properties;
      const id = attrs.find(attr => ts.isJsxAttribute(attr) && attr.name.getText() === "id");
      const value = id?.initializer?.getText();
      if (value === '"sticky-head"') heads++;
      if (value === '"chat-input"' && attrs.some(attr => ts.isJsxAttribute(attr) && attr.name.getText() === "placeholder")) fail(file, "chat input cannot have a placeholder");
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}
if (heads !== 1) failures.push(`Expected one sticky-head, found ${heads}`);
if (failures.length) { console.error(failures.join("\n")); process.exitCode = 1; }
else console.log("PASS: React architecture guardrails");
