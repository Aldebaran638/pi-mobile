# π Mobile 前端架构重构修改文档（源版本 `821dd9d` → v2.2）

> **已归档（2026-06）：** 本文描述的是已删除的旧前端 `web/`（`index.html`/`app.js`/`styles.css`）。
> 现行前端是 `frontend/`（Vite + React + TS），规则见根目录 `AGENTS.md` 与 `frontend/README.md`；
> 本文只作历史参考，不要照着它改代码。

本文档记录本次对 `pi-mobile-chat-frontend` 源码的**全部结构化改动、新增能力、缺陷修复与回迁接入指南**，方便你逐项核查并平滑移植回主项目。

---

## 一、本次改造文件总览

| 文件 | 变更类型 | 核心内容摘要 |
| :--- | :--- | :--- |
| `styles.css` | **重度重构** | 建立 Design Tokens v2（微灰 OLED 暗色 / 柔白微灰亮色 4 档表面、默认深蓝双态、4px 松弛间距、圆角阶梯、阴影/层级/动效令牌、`--caret` 光标色）；清零令牌区外全部硬编码色值；全面去气泡化；统一输入区上下两排 `20px/40px` 尺寸；隔离移动端 `:hover`；落地感叹号三态（方案 A）。 |
| `app.js` | **架构升级 + 修复** | 升级 `window.PI_THEME` 为运行时主题插件引擎 `window.PiThemeEngine`（v2.2，完全向下兼容）；支持 `tokens.{common,dark,light}`、`icons`（含多层 SVG `pi`、独立 `thinking`、已渲染卡片热替换）、`animations`（14 个独立动效槽位）与 `piMotion`（阻尼/形态内部运动/点击冲击）；修复发送键 `.ready` 数据驱动；清空输入框全部占位符；修复沙盒/WebView 剪贴板复制未捕获异常。 |
| `chat.html` | **轻度增强** | 为静态图标按钮添加 `data-icon="..."` 声明式绑定；在 `#menu-overlay` 内新增 `#menu-themes` 主题插件切换槽位；移除 `#chat-input` 默认 `placeholder`。 |
| `THEME_PLUGIN_SPEC.md` | **新增文档** | 主题插件 v2.2 完整开发规范与可替换能力清单（色彩、光标、圆角、全部图标、CSS 动效与 `π` 阻尼钩子）。 |
| `FRONTEND_ARCHITECTURE.md` | **新增文档** | 前端架构宪章、5 条不可逾越红线、防 AI 漂移三道防线及可直接粘贴进 `AGENTS.md` 的规则块。 |
| `check_architecture.mjs` | **新增工具** | 零依赖 Node.js 静态门禁脚本，自动拦截裸色值、裸 `:hover`、输入框占位符、JS 语法错误、核心契约破坏与重复硬编码 SVG。 |

---

## 二、逐模块详细修改清单

### 1. 视觉与令牌架构（`styles.css`）
1. **三档设计令牌体系升级**：
   - 暗色主画布由纯黑 `#000000` 调整为微灰 OLED 四档表面（`#0A0A0C` → `#131317` → `#1B1B21` → `#24242C`），缓解眩光与拖影；
   - 亮色主画布由纯白 `#FFFFFF` 调整为柔白微灰四档表面（`#F8F9FB` → `#ECEEF2` → `#FFFFFF` → `#E3E6EC`）；
   - 默认主题色定为**深蓝双态映射**（暗色 `#5C85FF` / 亮色 `#1E40AF`），新增 `--caret`（输入框光标色）与完整空间/圆角/阴影/层级/动效变量；
   - 清理令牌定义区之外原全部 26 处硬编码 `#hex` / `rgba()`，实现**令牌区外 0 硬编码色值**。
2. **彻底「去气泡化」与移动端交互加固**：
   - 顶栏按钮、输入区上排按钮、回形针、发送/停止按钮、下排全部工具按钮均无边框、无底色气泡，状态仅由图标颜色表达；
   - 用户消息保留柔和灰底条，去除外框；
   - 所有 `:hover` 样式收归 `@media (hover: hover)` 块内，彻底消除移动端触屏点完按钮后 `:hover` 粘滞变色的问题。
3. **顶栏、消息流与输入区精修**：
   - 上下文进度条收细为 `3.5px` 胶囊条并跟随 `--accent`（超阈值切 `--yellow` / `--red`）；
   - 消息间距与 Markdown 正文行高放宽至 `1.68`，思考块/工具卡/压缩卡统一左缘对齐与柔和引导线；
   - 输入区上排（`.composer-adv`）与下排（`.composer-tools`）统一为 **`20px × 20px` 图标 + `40px × 40px` 触控热区**，窄屏左对齐成列；
   - **感叹号三态（方案 A）**：普通聚焦仅亮中性描边；`mode-1 (!)` 实线主题色 + 主题淡底；`mode-2 (!!)` 改为**虚线警示黄（`--yellow`）+ 淡黄底**，不再与绿色主题插件撞色。

### 2. 主题插件引擎与核心逻辑（`app.js` + `chat.html`）
1. **运行时引擎 `window.PiThemeEngine`**：
   - API：`register` / `unregister` / `use` / `list` / `getActive` / `validate` / `getSchema` / `syncMode`；
   - 预置主题插件：**深蓝（默认 `deep-blue`）** 内嵌于 app.js（引擎回退底座）；其余内置主题（森翠/琥珀/暮紫/TNO 系列）已按「一主题一文件」外置为 `themes/<id>.js`，经 `PI_THEME_PLUGINS_QUEUE` 在 app.js 启动时统一注册，主题定义不在 app.js 内；
   - **默认激活值**：真实源码中默认激活 `deep-blue`（深蓝），不会强制切到 TNO（此前仅在 Canvas 预览壳中默认指向 TNO 便于测试）；同时 100% 向下兼容旧版 `window.PI_THEME`。
2. **全量图标热替换与动效解耦**：
   - 思考块左侧图标（`svg.tri`）抽离为 `THEME.icons.thinking` + `thinkingIconSvg()`，与 `<span class="tlabel">思考中…</span>` 独立分离；
   - 思考动效拆为 `thinkingIcon`（流式图标）、`thinkingLabel`（流式文字）、`thinkingToggle`（静态点击展开）三个独立槽位；
   - 工具图标加上 `data-tool-icon`，切换主题时屏幕内已渲染的历史工具卡、思考块、电池图标、计划模式双态图标（`planOff`/`planOn`）与日/夜间图标（`sun`/`moon`）全部原地热替换；
   - `icons.pi` 升级为同时支持纯 `d` 路径与完整多层 SVG；`piIcon` 开放 `piMotion.damp`、`piMotion.states`、`piMotion.onClick` 与点击脉冲 `animations.fabClick`。
3. **细节与健壮性修复**：
   - 发送按钮新增数据驱动状态类 `.ready`（`syncSendReady()`）：有文字或附件时图标亮起主题色，清空后自动暗回 `--muted`，运行中 `.is-stop` 亮功能红；
   - 移除 `chat.html` 与 `app.js` 中输入框全部 3 种形态的默认 `placeholder`；
   - 修复代码块复制按钮在沙盒/受限 WebView 下 `navigator.clipboard.writeText` 抛未捕获异常导致触发“启动错误”横幅的问题（新增 `execCommand("copy")` 降级与温和 Toast 兜底）。

---

## 三、移植回主项目的接入步骤

1. **替换核心文件**：
   - 将 `chat.html` 中的 `<section id="screen-chat">...</section>` 替换回主项目 `web/index.html` 的对应片段；
   - 用新版 `styles.css` 与 `app.js` 覆盖主项目对应共享文件（原有全部 WebSocket 消息协议、`/api/*` 接口、DOM ID、多会话与 Android 原生桥接逻辑均保持 100% 原样兼容）。
2. **部署防 AI 漂移门禁**：
   - 将 `FRONTEND_ARCHITECTURE.md` 与 `THEME_PLUGIN_SPEC.md` 放入主项目文档目录或根目录；
   - 将 `check_architecture.mjs` 放入 `scripts/`，并把 `FRONTEND_ARCHITECTURE.md` 第三节的规则块粘贴进主项目 `AGENTS.md` / `CLAUDE.md`；
   - 在 `package.json` 或 Git `pre-commit` 钩子中加入 `node scripts/check_architecture.mjs web/`。
3. **可选清理**：
   - 如果主项目上线时只需要保留默认「深蓝」而不展示 4 套内置示范主题，只需在 `app.js` 的 `BUILTIN_THEME_PLUGINS` 数组中保留 `DEFAULT_THEME` 即可，其余主题可独立拆成 `themes/*.js` 按需加载。

---

## 四、v2.3 增量更新（输入区降噪重排 + 三态多图标权限）

1. **三排压两排（空闲零噪音）**：`#btn-refresh`（仅 `drift` 漂移时显现）、`#btn-compact`（仅压缩中或上下文 `≥70%` 时显现，且点击顶栏进度条 `#ctx-chip` 也可触发）、`#btn-steer` / `#btn-queue`（仅流式运行中显现）收归至条件态折叠条 `#composer-adv`，空闲时完全不占高度；`#btn-bang` 与 `#btn-plan` 下移至唯一底栏左侧，右侧为「权限 / 模型 / 思考强度」。
2. **三态多图标权限系统**：`#btn-perm` 内置 `<span id="perm-icon" class="perm-ic">` 叠层图标容器，按 `strict`（盾牌锁 · 主题色）/ `ask`（询问盾 · 次级灰）/ `allow`（闪电盾 · 警示黄）独立切换，并同步纳入 `THEME_PLUGIN_SPEC.md` 的 `icons.permModes` 与 `animations.permTransition` 槽位（含 TNO 专属军工三态盾牌）。

## 五、主仓库接入位置

- 聊天 HTML 位于 `web/index.html` 中的 `#screen-chat` 区段，不单独维护 `chat.html`。
- `web/app.js`、`web/styles.css` 仍是共享入口；旧页面保留原结构，暂不逐页迁移。
- 在项目根目录执行 `npm run check:frontend`，检查实际部署的 HTML、JS 与 CSS。
