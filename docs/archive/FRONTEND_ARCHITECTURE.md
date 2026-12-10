# π Mobile 前端架构宪章与 AI 协作硬约束（v2.2）

> **已归档（2026-06）：** 本文描述的是已删除的旧前端 `web/`（`index.html`/`app.js`/`styles.css`）。
> 现行前端是 `frontend/`（Vite + React + TS），规则见根目录 `AGENTS.md` 与 `frontend/README.md`；
> 本文只作历史参考，不要照着它改代码。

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
- **MUST**：bash 卡片的**折叠标题在执行中与执行完毕后完全一致**（`describePurpose()` 目的摘要，如「运行 Node 脚本 · …」）。禁止把原始命令压成一行塞进标题——压扁再截断既看不全也不好看（旧 `show-cmd` 行为已废弃）。
- **MUST**：**执行中展开也要能看到完整命令**：卡片创建时就把完整命令挂成 `.tool-cmd`（与完毕后同一块），实时输出写进独立的 `.tool-out` 容器，绝不能覆盖命令块。执行中/完毕的展开形态必须一致。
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

### 9. 回合分组与过程展示框
- **MUST**：一个回合 = 一条用户消息触发的全部内容，从 `message_start` 一路延续到 `agent_settled`。`state.currentTurn` 在回合内**不因 `message_end` 清空**，后续 assistant 消息继续并入同一个 `.turn`；只有 `agent_settled`（pi 的 run-active 清零）才调用 `settleTurn()` 收尾。`agent_end` 带 `willRetry` 时不得收回合（自动重试是同回合延续）。兜底：新用户消息到达时先 `settleTurn()` 收掉上一回合。
- **MUST**：回合内部**按时序交替**排列「过程块 / 正文 / 过程块 / 正文…」：`thinking`、`toolCall`、`bashExecution`、上下文压缩、计划卡、协作问答卡进入过程块；模型写出的文字进入正文段。正文一出现就把当前过程块收口（`.done`，节点全部上移收起、DOM 保留），后续过程节点另开新块 —— 不许把所有过程节点堆到顶部再统一渲染正文。
- **MUST**：过程块与正文段都**懒创建**。纯正文回合不出现过程块；纯工具回合不留空气泡。
- **MUST**：`.process-box` 无背景、无边框、无内边距（裸板块，与思考块/工具块同一视觉语言）。左竖线与缩进**恒常挂在 `.process-window` 上**（收起态高度为 0 时自然不露出），展开只把竖线颜色换成 `--accent`：**展开/收起绝不允许产生任何位移**（按钮不动、节点不右跳）。
- **MUST**：那一行 toggle **只有图标 + `×N` 计数**（图标槽位 `icons.ui.process`），不写文字、不放右侧箭头；无障碍靠 `aria-label` / `aria-expanded` / `aria-controls`。
- **MUST**：运行中插话（转向 steering / 跟进 follow-up）的用户气泡**并入当前回合**的时序位置（过程块 → 用户气泡 → 过程块），不得因此把回合切成两个——切开会让同一个 run 渲染成两个回合，出现「过程块 ×1 紧跟过程块 ×6」这类看着像 bug 的相邻块。
- **MUST**：同一用户回合内若在 `agent_settled` 之后又来内容（pi 自动重试、断线重连、刷新后续传），`startAssistantTurn` 必须**续接**回原回合与原过程块（`state.reopen` + `turnEpoch` 守卫），只有新的用户消息才作废续接。
- **MUST**：节点槽 `.node-slot > .node-inner` 用 `grid-template-rows: 0fr ↔ 1fr` 做高度动画，使任意高度的节点可丝滑进出；`.evicted`（上移淡出）与 `.enter`（下方滑入）只改槽类，**不得移除 DOM**，展开时原样复原。
- **MUST**：压缩（`compaction_end` / `entry_appended` 的 `compaction`）与分支摘要（`branch_summary`）是**会话级卡片**，用 `sessionSlot()`：若当时有回合在跑（压缩会先中止它）先 `settleTurn(true)` 收口，然后卡片作为**聊天流顶层节点**（`compactionCard(..., parent=null)` → `hAppendNode`）按时序落在末尾，并 `state.reopen = null` 让后续内容另起回合。**禁止**用 `processSlot()` —— 那会把压缩卡塞进当前回合的过程框，出现"工具之后冒出压缩卡"的错位（刷新后按历史顺序又变回正确位置，前后不一致）。回放路径（`case "compaction"` / deferred 压缩大项）同样直接落在批次流里。同一次压缩可能同时收到 `compaction_end` 与 `entry_appended` 兜底 → 会话级卡片按"标签+meta+摘要前缀"去重，不画两遍。
- **MUST**：bang 指令卡（`!` / `!!` 与回放的 `bashExecution`）是**正文级内容**（`flowNode`），**不进过程框** —— 它是用户自己下发的指令，输出就是他要看的结果，放进会自动折叠的过程框就会出现"命令跑完却看不到结果"。卡片**默认展开**，标题单行回显命令（超出省略），正文顶部仅在命令多行或 >80 字符时给 `.tool-cmd` 完整命令，输出写在独立 `.tool-out` 里（`bash_chunk` 追加、`bash_result` 用服务端 `output` 定稿自愈）。实时与回放必须同一形态。
- **MUST**：过程块展开/收起**不得改变用户的滚动位置**。实现用 `anchorScrollOf(toggle)`：在高度过渡的 ~420ms 内逐帧补偿 `scrollTop`，让被点的按钮行在视口里保持不动；**禁止**在 toggle 里调用 `scrollBottom()`（那会把已经滑到底的用户猛地拽回底部）。用户主动开合后若已不在底部，就解除贴底跟随（`state.stick = false`），避免下一个流式事件再把他拽回去。
- **MUST**：过程块开合与块内 `details` 开合**互不联动**：窗口态下可以单独展开某个节点，也可以只展开板块而块内节点全保持收起。块内节点展开时行高靠 `1fr` 即时伸展，零延迟。
- **MUST**：流式期间开口的过程块只露**最近 3 个**节点（`PROCESS_WINDOW`），更旧的 `.evicted`；手动展开即恢复全部并停止驱逐，收起后（`.done` 态）全部收回。
- **MUST NOT**：`terminal-output` 卡片与通用 `.custom-msg` 不进过程块，它们留在主聊天流。
- **MUST NOT**：不再渲染 `.msg-meta`（模型名 / token 数 / 花费）。回合元信息交给过程块与底部状态灯。
- **MUST**：`auto_retry_end` 成功**不再**插「✓ 重试成功」系统提示（只有失败才报一行）。逐次重试属于同一次故障，不该在正文流里留一串噪声。
- **MUST**：连接故障的错误条**每个回合只保留最新一条**（新的错误替换旧的，不刷屏）；出现过哪些错误、各重复几次，由重试块的明细列表承担（按时间顺序记账，相邻同因合并为 `×N`）。因此错误**必须对每次 error/aborted 记账**，不能只在「整回合空手而归」时记账——否则跑过工具的回合永远看不到明细。
- **MUST**：重试明细**默认展开**（报错列表要一眼可见），点击才收起；`aria-expanded` 同步。
- **MUST**：重试块在**刷新后不得丢失**。`auto_retry_*` 是实时事件、不落盘，所以历史回放必须从**历史里的连续 `assistant` + `stopReason: error/aborted` 条目**重建同样的重试块（连续 error 合并为一簇，标签 `重试 N 次`，明细默认展开）；error 条目在回放时**不收尾回合**，后续成功内容仍写进同一回合。
- **MUST**：`(空回复)` 只用于「回合既无正文也无过程节点、且不属于连接故障」的真·空回复。故障回合（`.trouble-turn`）与续接回来的回合都必须先撤掉占位正文，避免出现「(空回复) + 红色报错」并排。
- **MUST**：断线重连后可能只收到 `message_end`（没有前置 `message_start`），错误消息也必须落地显示：`finishAssistant` 在无活动回合时对 error/aborted 主动开/续一个回合。
- **MUST**：重试块、系统提示等**时序提示**在有活动回合时要挂进该回合（`appendFlowEl`），否则会被后续节点挤到回合下方，时序错乱。
- **降级**：`@media (prefers-reduced-motion: reduce)` 下所有槽位过渡归零，窗口数量逻辑不变。
- **回放**：`applyHistoryItem` 按 `parts` 时序分流重建同样的交替结构；`stopReason === "toolUse"` 的条目不收回合，回合末条目直接落 `.done` 并加 `.instant`（同步批处理，禁止补播动画）。批次若从回合中间开始（分页边界），必须先在本批次内建一个回合再挂节点，**不得**留下顶层孤儿过程框。重进会话必须与实时结束后看到的结构完全一致。
- **窗口化批次**：一个 `.turn` 不允许跨两个历史批次（折叠/回填按批次顶层元素记账，跨批次会让一层把另一层的内容一起移出 DOM）。`hRenderRange` 进场清空回合引用、出场就地收尾，尾批次收尾的回合允许被续接。

### 10. 排队 dock（待执行消息队列）
- **MUST**：待执行消息用**输入区上沿的胶囊 + 浮层**承载（`.queue-dock` 挂在 `.composer` 内，`bottom:100%` 贴着输入框上沿），不再用顶部通栏横幅。空队列时 `.queue-dock.hidden` 完全折叠，不占布局。
- **MUST**：运行中排队的消息（转向 + 跟进）**只在 dock 里**表达：既不在聊天区渲染用户卡片，也不插「已排入转向/跟进队列」这类系统提示。pi 真正把它交给模型时才回显 `queue_update`（出队）+ `message_start(user)`（落卡片）——**用户卡片只在真实投递后出现**，位置也才是真实的。
- **MUST**：乐观渲染的去重必须按**文本指纹**（`suppressUserEchoText`）判定，不能无脑吞下一条 `message_start(user)`：否则排队消息真实投递时会被误吞，用户卡片永远不出现。指纹匹配 `splitUploadNotes()` 解析后的文本或原始前缀（附件附注场景）。
- **MUST**：浮层 `.queue-pop` 是**缓缓拉出**的（`max-height` + `opacity` + `translate(-50%,10px→0)` 一起过渡，约 300ms），不是瞬间出现的弹窗；收起态 `border-width: 0`，否则 `max-height:0` 仍会留 2px 高。展开/收起以 `.open` 类表达，`aria-expanded` 同步。
- **MUST**：胶囊里两名徽标区分语义 —— ⚡ `steering`（插入当前回合的中途插话）/ ≡ `followUp`（本轮结束后跟进），并附首条预览；点胶囊展开浮层，点空白或滚动消息区收起，`aria-expanded` 同步。
- **MUST**：`.composer` 必须是 `position: relative`（dock 的定位基准），否则 `bottom:100%` 会解析到更外层容器、胶囊飞出屏幕。
- **MUST**：徽标图标走主题槽位 `icons.steer` / `icons.queue`（`applyThemeIcons()` 换主题时就地重绘），不在核心写死 SVG。
- **暂缺**：逐条删除排队消息需要服务端按条移除能力，pi 只提供 `clearQueue()` 全清，故当前列表只读。

### 11. 思考强度小组件（`widgets.thinkSelector`）
- **MUST**：强度选择器的形态由主题 `widgets.thinkSelector` 决定，共 6 个内置预设：`slider`（默认）/ `chip` / `vernier` / `bars` / `arc` / `hex`，也允许 `{ type: "custom", render(ctx) }` 由主题自定义。
- **MUST**：渲染器只能通过 `ctx`（`container / levels / initialIndex / colors / icons / onPreview / onCommit / onCancel`）工作，禁止读全局主题状态；颜色与线宽取自 `icons.effortColors` / `icons.effortWidths`（未定义时回退默认 7 档）。
- **MUST**：`validate()` 遇到未知预设名或形状不对的 custom 渲染器要报错，不得静默回退。
- **MUST**：`prefers-reduced-motion: reduce` 下不引入额外动画；所有形态用 `pointerdown/move/up` 手势，不依赖 hover。

### 12. 计划模式：计划卡是正文级板块，批准后不重复
- **MUST**：`提出/已批准的计划`、`协作问答` 属于**正文级内容**（用户必须看见并审阅），落点是 `flowNode()`：回合内的时序位置（并收口前面的过程块），**不得**塞进会自动收起的 `.process-box`；回放时落在当前批次的 fragment 内，不许逃到实时聊天流。
- **MUST**：计划卡是**裸板块**——无边框、无底色、无圆角，与思考块/压缩卡同族几何；展开后的正文靠 `--accent` 左侧竖线表达层级，绝不用气泡包裹。
- **MUST**：`approved-plan` 只渲染**一行**「✓ 已批准执行」标记。pi 的 approved-plan 正文是「The user approved this plan…」+ 计划全文，整段渲染等于把计划重复一遍。
- **MUST**：批准即把计划模式拉回关闭（`setPlanUI(false)`），不等服务器回包。
- **MUST（服务端）**：`collaboration-plan-state` 自定义条目一落盘就广播 `plan-state`。只等 `agent_settled` 的话，点「执行计划」后 pi 会先写 `active:false` 再**立刻开新回合**，整个执行回合期间手机上的计划按钮都会停留在"开启"。

### 13. 后台终端弹层（`term-modal`）
- **MUST**：输入区终端按钮打开的是**弹层**（列表页 → 详情页），不再用首层浮菜单。列表页每行 = 状态点 + 名称 + 中文状态（运行中/空闲/退出 N）+ 进入箭头；详情页 = 返回、状态点+名称、信息抽屉、关闭、输出区（`role="log"`）、底部输入条（`$` + 输入框 + `^C` + 发送）。
- **MUST**：输出是**实时流**：订阅走 `terminal-subscribe {id}`，服务端每 200ms 轮询 `PersistentTerminals.preview()` 只把新增后缀推 `terminal-data {id,text,reset,state,commandState,exitCode,command}`；`reset:true` 表示服务端环形缓冲被裁剪、客户端要整屏替换。**不可**用 `read()` 驱动（会抢占模型自己的读取游标）。
- **MUST**：客户端断开 / 切换详情 / 关闭弹层时必须 `terminal-unsubscribe`；服务端在 `ws close`/`error` 时清理对应定时器（`stopTermStreams`），否则轮询会空转。
- **MUST**：输入走 `terminal-input {id,data}`（原始字节，不做命令分组），`^C` 走 `terminal-signal {id,signal:"SIGINT"}`（服务端写 `\x03`）。
- **MUST**：详情页默认跟随最新输出；用户上滑离开底部后出现「↓ N 条新输出 / 回到底部」胶囊，点击恢复跟随。
- **MUST**：弹层只吃主题令牌，`prefers-reduced-motion: reduce` 下不加额外动效；悬停一律在 `@media (hover: hover)` 内。
