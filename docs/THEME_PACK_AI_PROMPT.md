# 给 AI：为 π Mobile 制作主题插件

先阅读 `REQUEST.json`、`docs/FRONTEND_ARCHITECTURE.md` 和 `docs/THEME_PLUGIN_SPEC.md`，再按用户另行提供的视觉需求制作。若用户没有提出设计方向，先向用户确认，不要自行改写应用。

- **新建**（`mode: new`）：以 `theme.js` 为模板，使用唯一、稳定的 ASCII `id`（例如 `my-theme`）和可读的 `name`。
- **编辑**（`mode: edit`）：以 `theme-source.json` 指定的主题为基准，保留未要求改动的造型、令牌、图标、动效和亮暗行为。`piMotion` 中 `{ "source": "…" }` 是函数源码快照；若要保留钩子，请编写实际函数，不要把快照对象注册成钩子。为修改版分配独立 `id`，让原主题仍可选；如果沿用原 CSS，请同步将该主题选择器中的 ID 替换成新 ID。内置主题的原定义可在 `reference/app.js` 按原 ID 查找。

## 必须遵守

1. 交付独立的 `theme.js`，使用 `window.PiThemeEngine.validate(plugin)`、`register(plugin)`，不自动切换当前主题。不要改核心 HTML/JS/CSS 或服务器、APK、会话及消息协议；不要交付改过的 `reference/`。
2. 使用插件令牌表达主题颜色、圆角与其他可替换样式。分别检查 `tokens.dark` 和 `tokens.light` 的对比度；不要改变按钮布局、可点击区域、输入框三态语义或增加默认占位文字。
3. 用协议指定的 `icons` 槽位。`icons.pi` 是 48×48 视图盒里的路径或 SVG 内层片段，静态菜单预览不依赖动效。`icons.ui.themeAdd` / `icons.ui.themeEdit` 是独立的 24×24 槽位，可只替换其中一个。
4. 仅在已规定的动画槽位或 `piMotion` 内写主题动效。尊重 `prefers-reduced-motion`，不要引入闪烁、呼吸光或持续发光。插件 CSS 如有需要，用 `[data-theme-plugin="你的-id"]` 限定作用域，所有悬停限定在 `@media (hover: hover)` 下。
5. 不发网络请求、不加载外部素材或依赖、不读存储或运行其他业务代码。提供本地图形；只用干净的 SVG 内层元素，不写事件处理属性、脚本或外部引用。

## 验收和回传

1. 运行 `node check_architecture.mjs reference` 和 `node --check theme.js`。前者只检查参考前端，不能代替插件运行验证。
2. 在隔离浏览器把经审查的 `theme.js` 载入 π Mobile，检查 `PiThemeEngine.list()` 里可见，`PiThemeEngine.use(id)` 可正常切换。把 `validate(plugin)` 的错误和警告处理干净；验证深浅模式和窄屏菜单，若改了图标或动效也要验证相关状态。
3. 按 **`DELIVERY.md`** 回传一个可下载的 UTF-8 `theme.js`，不要把参考源码或文档一同交付。回复中可简述改了什么、主题 ID 和实际运行过的检查。没有运行浏览器就注明未验证，不要虚报通过。
