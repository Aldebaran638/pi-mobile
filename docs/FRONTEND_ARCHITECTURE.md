# π Mobile 前端架构宪章与 AI 协作硬约束（v2.2）

> **致所有后续参与本项目的开发者与 AI 编程助手（Cursor / Claude Code / Codex / Gemini / Copilot）**：
> 在修改 `chat.html`、`styles.css`、`app.js` 或编写主题插件前，**必须先阅读本文档**，并在完成修改后执行 `node check_architecture.mjs` 通过全部静态门禁校验。

---

## 一、五条不可逾越的架构红线（MUST / MUST NOT）

### 1. Design Tokens 绝对统一（零裸色值）
- **MUST**：所有颜色、阴影、遮罩、间距、圆角、过渡时长必须引用 `styles.css` 顶部定义的 CSS 变量（`--surface-0` ~ `--surface-3`、`--accent*`、`--caret`、`--border*`、`--text`、`--muted`、`--green/--red/--yellow`、`--sp-*`、`--radius*`）。
- **MUST NOT**：严禁在令牌定义区之外写入任何硬编码 `#hex`、`rgb()`、`rgba()`。
- **双态基调**：默认暗色采用微灰 OLED 四档表面（`#0A0A0C` 起步），日间采用柔白微灰四档表面（`#F8F9FB` 起步），默认主题色为**深蓝双态映射**（暗色 `#5C85FF` / 亮色 `#1E40AF`）。

### 2. 彻底「去气泡化」极简原则
- **MUST NOT**：严禁给顶栏按钮（`.icon-btn`）、输入区上排按钮（`.adv-btn`）、回形针（`.attach-btn`）、发送/停止按钮（`.send-btn`）以及下排工具按钮（`.ct-btn`）添加外框边框或底色气泡。
- **MUST**：所有图标按钮的状态必须仅靠**图标颜色**表达（例如发送按钮空态 `--muted`、可发送 `.ready` 为 `--accent`、停止 `.is-stop` 为 `--red`），点击反馈仅用轻度透明度变化与微缩放。
- **MUST**：所有 `:hover` 样式必须包裹在 `@media (hover: hover)` 中，杜绝手机触屏点完后样式粘滞。

### 3. 输入区几何与三态语义规范
- **尺寸对齐**：输入区上排（`.composer-adv`）与下排（`.composer-tools`）统一采用 **`20px × 20px` 图标 + `40px × 40px` 触控热区**，窄屏移动端保持左对齐一致基线。
- **零默认占位符**：`#chat-input` 在普通 / `!` / `!!` 全部三种形态下严禁设置 `placeholder` 默认文本。
- **感叹号三态（方案 A）**：
  - `mode-0`（普通聊天）：普通聚焦仅高亮中性描边，不占用主题色；
  - `mode-1`（`!` 输出喂模型）：实线主题色边框 + 主题淡底 + 柔和外环；
  - `mode-2`（`!!` 仅本地日志）：**虚线警示黄边框（`--yellow`）** + 淡黄底，严禁绑回 `--green`（避免与绿色主题插件撞色）。

### 4. 图标与主题单一归口（禁止野生 SVG）
- **MUST**：所有界面图标统一维护在 `app.js` 的 `DEFAULT_THEME.icons` 中，静态按钮通过 `data-icon="..."` 声明式挂载，动态元素通过 `THEME.icons` / `TOOL_ICON` / `thinkingIconSvg()` 渲染。
- **MUST**：思考板块左侧图标（`svg.tri`）与右侧文字（`span.tlabel`）必须保持 DOM 独立分离，严禁合并。
- **MUST NOT**：严禁在业务代码或 `chat.html` 里新增脱离 `THEME.icons` 管理的裸 `<svg>`。

### 5. 皮肤定制必须走主题插件协议（严禁污染核心）
- **MUST**：任何新主题（包括色彩、圆角几何、图标替换、图标动效、`π` 阻尼与点击动效）必须以标准插件对象通过 `window.PiThemeEngine.register(plugin)` 注册，不得在核心 `styles.css` 或 `app.js` 业务逻辑中写死某套皮肤的专属分支。
- **校验要求**：所有插件必须通过 `window.PiThemeEngine.validate(plugin)` 校验；详细可替换槽位见同目录 `THEME_PLUGIN_SPEC.md`。

---

## 二、落地防漂移的三道防线（建议直接接入项目仓库）

1. **仓库级 AI 指令文件（事前约束）**
   将本节下方的「AI 协作指令块」粘贴进你主项目根目录的 `AGENTS.md`（或 `.cursorrules` / `CLAUDE.md`），让每个新开会话的 AI 在写第一行代码前先读架构红线。
2. **自动化静态门禁（事中拦截）**
   当前实现共 8 项：`CSS-TOKENS`、`MOBILE-HOVER-GUARD`、`NO-INPUT-PLACEHOLDER`、`JS-SYNTAX`、`THEME-ENGINE-CONTRACT`、`ICON-SINGLE-SOURCE`、`NO-TDZ-TYPEOF-STATE`、`CSS-SYNTAX`（括号平衡 + 拒绝游离引号；一个 `'.foo {` 笔误会让浏览器吞掉其后整段规则，表现为"样式写了却不生效"）。
   将 `check_architecture.mjs` 放入项目（如 `scripts/check_architecture.mjs`），并在 `package.json` 的 `scripts` 或 `.git/hooks/pre-commit` 中加入：
   ```bash
   node scripts/check_architecture.mjs web/
   ```
   一旦任何 AI 引入裸色值、裸 `:hover`、输入框 `placeholder`、破坏主题引擎契约或重复硬编码 SVG，脚本直接报错到具体行号并阻断提交。
3. **运行时插件自检（事后兜底）**
   在浏览器控制台或测试套件中，调用 `PiThemeEngine.validate(plugin)` 与 `PiThemeEngine.getSchema()`，确保第三方或 AI 生成的主题插件不会写入非法变量或越界样式。

---

## 三、可直接复制到 `AGENTS.md` / `CLAUDE.md` 的标准规则块

```markdown
## Frontend Architecture Rules (π Mobile Chat UI)
- Read `FRONTEND_ARCHITECTURE.md` and `THEME_PLUGIN_SPEC.md` before modifying `chat.html`, `styles.css`, or `app.js`.
- Never write hardcoded hex/rgb/rgba colors outside the `:root` and `[data-theme="light"]` token blocks in `styles.css`.
- Keep all icon buttons borderless and bubble-free; wrap every `:hover` rule inside `@media (hover: hover)`.
- Never add `placeholder` text to `#chat-input` in any mode.
- Register all new icons in `DEFAULT_THEME.icons` and implement all visual skins/animations exclusively via `window.PiThemeEngine.register(...)`.
- After every frontend edit, run `node check_architecture.mjs` and ensure all checks pass before finishing.
```

---

## 四、本项目补充约定（v2.3 聊天页落地）

### 1. 吸顶只允许一个实现：`#sticky-head`
- **MUST**：所有「滚过顶部后仍然常驻」的块标题（思考 / 上下文压缩 / 长工具输出）统一由 `#sticky-head` 承载，它是 `.chat-area` 内 `#chat-messages` 的兄弟节点。
- **MUST NOT**：严禁再给 `details.thinking summary`、`details.compaction-card summary`、`details.tool-exec summary` 添加 `position: sticky` —— 那会与吸附头重复并遮挡正文。
- **样式零成本原则**：吸附头内部放的是被吸附块 `summary` 的 1:1 克隆（外层 `details` 沿用原块 class + `.sticky-clone`，并置 `open` 以保持三角姿态）。因此主题插件通过 `.thinking / .compaction-card / .tool-exec` 选择器写的动效与配色自动生效，禁止为吸附头另写一套皮肤分支。
- **选取规则**（`stickyPick()`）：文档序中最后一个「标题已越过消息区顶边、且整块尚未滚出视口」的展开块；`tool-exec` 额外要求展开高度 ≥ 200px，短输出不占用吸附位。
- **退化规则**：没有任何展开块越过顶部时，显示上一条用户提问的单行缩写（`.su-text`，省略号截断）。
- **交互**：点击吸附头 = 折叠被吸附的块；退化态点击 = 滚回该条提问。克隆体带 `aria-hidden` + `tabindex="-1"`，键盘焦点仍归聊天流本体。
- **让位**：吸附头高度写入 `--sticky-h`，`.jump-btn` 据此下移，两者不得重叠。

### 2. 空回合的两种命运
- 只有 `toolCall`、本轮还会继续的助手消息（`stopReason === "toolUse"`）：气泡加 `.is-blank` 并 `display: none`，工具卡本身已在聊天流中，不再输出「(空回复)」。
- `error` / `aborted` / `length` 且确实没有正文：仍显示 `(空回复)` 并保留错误条，用户需要知道「这一轮什么都没拿到」。

### 3. 工具图标「至少动完一轮」
- **MUST**：实时工具卡片（`makeToolCard(live=true)`、`liveBashItem`）创建时给图标加 `.tool-motion`；默认主题由 `.theme-default-tool-motion .tool-motion` 播放 `toolRunCycle`（`--dur-tool-cycle`，480ms）无限循环。
- **MUST**：结果先渲染进 body，`ok/error` 状态与 ✓/✗ 由 `afterToolCycle()` 在第一轮动画结束时（`animationiteration` 冒泡）再落定 —— 工具秒回也能看见动画，慢工具则一直循环到真正结束。
- **主题兼容**：等待时长取图标子树里最短的一轮动效（主题自带动效同样算，如 TNO 的 1.5s 激光扫描），上限 `TOOL_CYCLE_MAX_MS = 1600ms` 兜底；无动画（`prefers-reduced-motion` 或主题未定义）时立即落定。
- **MUST NOT**：历史回放（`done=true` 或 `live=false`）不得武装动画，避免翻旧会话时满屏乱动。

### 4. 主题卡片的划出操作（编辑 + 删除）
- **MUST**：卡片表层 `.theme-face` 只装主题选择按钮；`编辑` 与 `删除` 一律放进下层的操作轨道 `.theme-actions`。轨道**只由「右划」揭示**（手指向右拖），固定落在卡片左侧；纵向手势必须让给面板滚动（`touch-action: pan-y` + 轴向判定）。
- **MUST**：「左划」永远不揭示轨道 —— 已开时它负责收回，未开时只做阻尼回弹（`THEME_SWIPE_BACK_MAX`，最多让位 18px 后弹回原状）。拖动起点必须锚定当前开合态（`base`），否则已开状态下再拖会跳回零点。
- **MUST**：`pointerdown` 立刻 `setPointerCapture()`。轨道露出后卡片可视区只剩几十像素，等轴向判定完再抓指针的话，第一跳就落到轨道按钮上，左划再也收不回。
- **MUST**：轨道用 `flex-direction: row-reverse` 排列，保证删除键永远在最外侧（靠近卡片边缘，不贴着正文）。
- **MUST**：轨道收起时 `aria-hidden="true"` + `pointer-events: none` + 子按钮 `tabIndex = -1`，不得留在 Tab 序列里。
- **MUST**：两段式确认 —— 第一击文案变「确定？」，第二击才调用 `retireTheme()`；确认态 4 秒无操作自动收回并复位。
- **MUST**：删除记录写入 `localStorage["pi-theme-hidden"]`，`PiThemeEngine.register()` 与内置主题装载都要尊重它，否则刷新即复活；同时保留 `RETIRED_THEMES` 快照，菜单末尾提供「恢复已删除的主题」。
- **MUST NOT**：默认深蓝（`DEFAULT_THEME.id`）不提供删除按钮，它是所有回退路径的底座；它的划出宽度也随之收窄（`THEME_SWIPE_REVEAL_SOLO`）。

### 5. 用户展开的思考块不许被自动关掉
- **MUST**：`finishAssistant()` 重建气泡前先记录该消息里各思考块的展开状态，重建后原样恢复；历史回放（`applyHistoryItem()`）同样恢复。
- **MUST**：展开状态以 `消息时间戳:块序号` 记入 `OPENED_THINKING`（上限 300 条），由 `#chat-messages` 上的 `toggle` 捕获监听维护；`toggle` 是异步派发的，元素已脱离聊天流的事件必须忽略，否则会误记账。
- **理由**：流式思考块正在被阅读时，紧接着的 `message_end`（工具调用/新消息）会重建整条气泡；不保留就会把用户正在读的内容突然折叠。

### 6. 运行中的 bash 标题显示真实命令
- **MUST**：`tool-exec.running` 的 bash 卡片，折叠态标题（`.tool-args`）显示**发出去的命令本体**（空白压扁，`show-cmd` 限最多 3 行 + 省略号），而不是「运行 npm 脚本 · xxx」这类目的摘要。理由：执行中的摘要回答不了「到底在跑什么」。
- **MUST**：卡片完成（`finishToolCard()` 的 `afterToolCycle` 回调内）才收回成一行目的摘要，与状态灯翻转同一帧发生，不做第二次跳动。展开态 body 顶部始终保留完整原始命令（`.tool-cmd`）。
- **MUST NOT**：历史回放（`done=true` 建卡）不得进入 `show-cmd` 形态 —— 长命令不该把历史列表撑高。


### 7. 长工具输出必须可折叠、可展开，且展开控件走设计体系
- **MUST**：`.tool-body` 超过 240px 时加 `.long`（CSS `max-height: 240px; overflow: hidden`），并在其后挂一个 `.expand-btn`；判定阈值与 CSS 上限必须一致，由 `attachLongToggle()` 单点维护。
- **MUST**：`.expand-btn` 是行内动作按钮 —— 无底色、无边框、颜色走 `var(--muted)`，按压反馈用 `:active`，悬停只写在 `@media (hover: hover)` 内。它曾经零样式，被浏览器画成默认白底凸起块，是设计体系的漏网之鱼。
- **MUST**：正文重写（`renderToolBody()`）后重新量高并重建按钮，同时保留用户已展开的阅读状态（`wasOpen`）；历史窗口化时正文先落在 `DocumentFragment`（`scrollHeight` 恒 0），由 `scheduleLongToggle()` 在入 DOM 后补挂。
- **MUST NOT**：不得用内联 `max-height` 之外的方式（如再套一层 wrapper）实现折叠，避免与主题插件的 `.tool-body` 样式打架。


### 8. 工具执行情况标记是主题槽位
- **MUST**：工具行右侧的 ✓ / ✗ / 运行点由 `toolStatusInner(st)` 单点产出，槽位为 `icons.ui.toolOk` / `toolError` / `toolRunning`；渲染统一走 `paintToolStatus(el, st)`，元素带 `data-tool-status`，`applyThemeIcons()` 负责切主题时原地热替换已渲染的行。
- **MUST**：`toolOk` / `toolError` 是 24 视图盒内层图形（核心包成 15px 描边 `svg.ic`）；`toolRunning` 是**整段标记**，默认 `<span class="pulse"></span>`，主题可换成任意 `<svg>`。两种形态不要混用。
- **MUST NOT**：不得再直接引用 `ICON.checkSm` / `ICON.xSm` 画工具状态，也不得把状态槽位默认值写进内置插件副本 —— 图标单一归口在 `DEFAULT_THEME.icons.ui`。
- **不属于主题**：状态标记的**时机**（`afterToolCycle()` 的"至少动完一轮"）与语义（run/ok/error 三态）是核心行为；主题只能换造型、颜色（`--green` / `--red` / `--yellow`）与动效（`animations.toolPulse` 等）。
- **MUST**：语义色必须落到标记本体 —— `details.tool-exec summary .ic { color: var(--accent) }` 会盖住 `.status` 的继承色，所以核心样式里另有 `.{running|ok|error} .status .ic` 三条把它拉回 `--yellow` / `--green` / `--red`。主题若要改色（例如运行态用主色），用更高特异性的选择器覆写，不要删这三条。
