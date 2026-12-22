# project rules here
手机上改过的项目规范

# 前端架构封板（非聊天端）

底座三层 `components/common/`、`components/layout/`、`components/overlays/` 必须保持 0 业务依赖：不得引用 `store`、`domain`、`transport`、`screens` 或任何业务目录。门禁 `test/uiArchitecture.test.ts` 的 `BASE_IMPORT_ALLOWLIST` 保持 `{}`，新增例外就是倒退。

## 底座零件（非聊天页只用这些拼装）
- 布局层 `components/layout/`：`AppShell`（纯插槽，状态由 `navigation/AppChrome` 喂）、`PageHeader`、`PageStage`（统一阅读列 `--read-width`）、`PageBackdrop`。
- 浮层层 `components/overlays/`：`ModalSheet`、`Popover`、`PullUpTray`、`InlineBannerSheet`、`Lightbox`、`Toast`。弹窗 `Esc` 在捕获阶段拦截（`preventDefault` + `stopImmediatePropagation`），不会穿透到底层聊天「停止生成」。
- 基础零件 `components/common/`：`Button`、`Input`、`IconButton`、`Switch`、`SegmentedControl`、`SurfaceCard`、`ListRow`、`NavGroup`、`NavItem`、`CollapsePanel`（`0fr <-> 1fr`）、`SmoothRemoveRow`（`1fr -> 0fr`）、`StatusDot`、`StatusBadge`、`CustomModule`。

## 统一状态零件
全站状态只用 `StatusDot` + `StatusBadge`，5 档语义 `tone`：`active`（青：运行中）、`ok`（绿：完成/已放行）、`warn`（琥珀：待验证/接近上限）、`err`（珊瑚红：报错/已拦截）、`muted`（灰：空闲/已归档）。

## 自定义模块登记制
只有全 App 出现一次的特殊可视化（当前：`usage-heatmap`、`task-dependency-flow`）才允许用 `<CustomModule registryId title>`。未登记的 `registryId` 会被门禁 `custom-module-registry` 直接拦下；禁止拿它包整页或替代顶栏/侧栏/弹窗。

## 弹窗动效
- 进场只做纯位移（14px 上滑），首帧 `opacity: 1` 不透明；遮罩不做淡入（淡入会漏出背后聊天，U742552）。退场保留 210ms。
- 业务 CSS 不许写 `animation: none` / `transition: none` 杀掉弹窗与浮层动效（`prefers-reduced-motion` 与聊天/输入区冻结红线除外）。

## 两道门禁（改前端必跑）
```bash
cd frontend
npx vitest run test/uiArchitecture.test.ts   # 静态：底座纯净、禁裸控件、禁杀动效、CustomModule 登记
node tools/check-ui-runtime.mjs               # 运行时：1962 暗/亮 × 390/1280 全非聊天路由，0 溢出 0 塌陷 0 报错
npm run typecheck
npm run build
```
