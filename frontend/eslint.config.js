import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["coverage/**", "dist/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  {
    // 终端转义解析必须直接匹配 ESC 控制符，这是它唯一的输入。
    files: ["src/domain/ansi.ts"],
    rules: { "no-control-regex": "off" },
  },
  {
    files: ["tools/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // 巡检器里的 page.evaluate 回调在浏览器里执行，会用到 document / window。
    files: ["tools/check-ui-runtime.mjs"],
    languageOptions: { globals: {...globals.node, ...globals.browser} },
  },
  {
    files: ["public/sw.js"],
    languageOptions: { globals: globals.serviceworker },
  },
);
