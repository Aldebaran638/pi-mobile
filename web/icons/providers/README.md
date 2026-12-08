# 厂家标识 (provider marks)

模型选择器与输入区模型按钮上的厂家 logo。

- 来源: 各厂家官方 logo(用户上传的 `provider-icons-clean.zip`, 512×512 RGBA, 单色 + 透明底)。
- 处理: 按 alpha 裁掉四周留白 → 等比放进 96×96 画布(留 4% 边距) → 导出 PNG。
- 用法: 只取 **alpha 通道**, 当 CSS `mask` 用, 颜色走 `currentColor`
  (见 `styles.css` 的 `.m-vendor.pv`)。因此昼/夜主题、行内 muted、选中态 accent 全自动跟随,
  **不需要** dark/light 两套图。
- 显示尺寸: 列表行/分组头 18px, 输入区按钮 17px(都是 @2x/@3x 下 96px 足够)。
- 键名对应: `google → gemini.png`, `kimi → moonshot.png`, `glm → zhipu.png`。
- 新增厂家: 放同名 PNG, 并在 `app.js` 的 `PROVIDER_MARKS` 里加一条映射即可;
  没 PNG 的厂家回退主题线稿(`themes/README.md` 的 `icons.models`)。
