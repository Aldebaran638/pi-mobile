# π Mobile 项目协作指引

## 前端架构（聊天页 v2.3）

- 修改 `web/index.html` 的聊天区域、`web/styles.css`、`web/app.js` 或主题插件之前，先读 [前端架构宪章](docs/FRONTEND_ARCHITECTURE.md) 和 [主题插件规范](docs/THEME_PLUGIN_SPEC.md)。其他页面暂保留原结构，后续逐步按此规范适配。
- 颜色使用 Design Tokens；图标按钮去边框、去底色气泡；悬停样式只写在 `@media (hover: hover)` 内。聊天输入框各模式均不设默认 `placeholder`。
- 新图标在 `DEFAULT_THEME.icons` 管理；皮肤和主题动效通过 `PiThemeEngine.register(...)` 注册。只安装可信来源的脚本主题，`validate()` 是契约检查，不是沙箱。
- 前端改动后运行 `npm run check:frontend`；视觉变化用隔离端口和真实浏览器截图验证。
- 吸顶只允许 `#sticky-head` 一处实现（见 `docs/FRONTEND_ARCHITECTURE.md` §四）；禁止给块 `summary` 再加 `position: sticky`。

## Vite / React 前端

- 新业务在 `frontend/src/`，按 `transport`、`domain`、`store`、`hooks`、`components` / `screens` 分层；路由和标准消息模型分别由 `sessionRouter` 和 `chatReducer` 负责。边界数据用运行时 schema 或 `unknown` 收窄，不用 `any`。
- 每个源码文件最多 300 行（纯类型定义和测试除外）；颜色使用 `styles/tokens.css`，仅主题引擎处理插件样式。聊天滚动写入只由 `useStickToBottom` 负责，吸顶保留唯一 `#sticky-head`。
- 校验：`npm run check:frontend:react`，以及 `cd frontend && npm run typecheck && npm run lint && npm test && npm run build`。涉及旧 `web/` / 主题制作包时继续运行原有 `npm run check:frontend`。视觉改动在隔离端口用真实浏览器验收。
- Android 快照要求构建内的 `/index.html`、`/app.js`、`/styles.css`；保留独立 `/themes/` 和旧制作包参考目录，不用 bundle 反替代参考源码。
