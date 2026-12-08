# π Mobile 项目协作指引

## 前端架构（聊天页 v2.3）

- 修改 `web/index.html` 的聊天区域、`web/styles.css`、`web/app.js` 或主题插件之前，先读 [前端架构宪章](docs/FRONTEND_ARCHITECTURE.md) 和 [主题插件规范](docs/THEME_PLUGIN_SPEC.md)。其他页面暂保留原结构，后续逐步按此规范适配。
- 颜色使用 Design Tokens；图标按钮去边框、去底色气泡；悬停样式只写在 `@media (hover: hover)` 内。聊天输入框各模式均不设默认 `placeholder`。
- 新图标在 `DEFAULT_THEME.icons` 管理；皮肤和主题动效通过 `PiThemeEngine.register(...)` 注册。只安装可信来源的脚本主题，`validate()` 是契约检查，不是沙箱。
- 前端改动后运行 `npm run check:frontend`；视觉变化用隔离端口和真实浏览器截图验证。
- 吸顶只允许 `#sticky-head` 一处实现（见 `docs/FRONTEND_ARCHITECTURE.md` §四）；禁止给块 `summary` 再加 `position: sticky`。
