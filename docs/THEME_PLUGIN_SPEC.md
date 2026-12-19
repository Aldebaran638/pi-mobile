# π Mobile 主题插件开发与可替换能力规范（v2.2 终版）

本文档定义了 **π Mobile 前端架构（v2.2）** 中「主题插件（Theme Plugin）」的完整协议、全部可替换槽位与接入方式。任何符合本规范的插件，均可在**不修改核心业务代码**的前提下，热替换色彩、光标、圆角几何、全部图标、图标动效以及 `π` 状态阻尼与点击物理动效。

---

## 一、插件基本结构与注册方式

1. **启动前静态注入（兼容旧版）**：在主题引擎启动前定义 `window.PI_THEME = { ... }`，启动时自动注册并激活。
2. **运行时动态注册（推荐）**：调用 `window.PiThemeEngine.register(plugin)` 注册，随时通过 `window.PiThemeEngine.use(id)` 实时热切换（已渲染在消息流里的思考图标、工具图标、电池图标、光标色与圆角均会原地刷新）。

```js
window.PiThemeEngine.register({
  id: "my-custom-theme",
  name: "自定义主题",
  swatch: "#34f5e6",
  tokens: {
    // 不分暗/亮模式的几何形态令牌（如尖锐直角风格）
    common: {
      "--radius-sm": "0px",
      "--radius": "0px",
      "--radius-md": "0px",
      "--radius-lg": "0px",
      "--radius-pill": "0px"
    },
    dark: {
      "--accent": "#34f5e6",
      "--accent-strong": "#12b8aa",
      "--pi-spark": "#8afff5",
      "--accent-bg": "#0b2a2d",
      "--accent-ink": "#041315",
      "--accent-soft": "rgba(52, 245, 230, 0.18)",
      "--caret": "#34f5e6"
    },
    light: {
      "--accent": "#0b6e6a",
      "--accent-strong": "#074f4c",
      "--pi-spark": "#14b8a6",
      "--accent-bg": "#dcebe8",
      "--accent-ink": "#ffffff",
      "--accent-soft": "rgba(11, 110, 106, 0.14)",
      "--caret": "#0b6e6a"
    }
  },
  icons: {
    // 支持纯 d 路径字符串，或完整多层 SVG 片段（以 < 开头）
    pi: '<polygon points="10,12 38,12 38,16.5 32.5,16.5 32.5,38 28.5,38 28.5,16.5 19.5,16.5 19.5,38 15.5,38 15.5,16.5 10,16.5" fill="currentColor" stroke="none"/>',
    thinking: '<polygon points="10,2 18,10 10,18 2,10" fill="none" stroke="currentColor" stroke-width="1.8"/>'
  },
  animations: {
    thinkingIcon: "details.thinking.streaming summary .tri { animation: spin 1.6s steps(8) infinite; } @keyframes spin { to { transform: rotate(360deg); } }",
    thinkingLabel: "details.thinking.streaming summary .tlabel { animation: blink 1.1s steps(2) infinite; } @keyframes blink { 50% { opacity: 0.45; } }",
    thinkingToggle: "details.thinking[open] summary .tri { transform: rotate(180deg); }",
    toolIconRunning: "details.tool-exec.running summary .ic { animation: pulse-op 0.8s steps(2) infinite; } @keyframes pulse-op { 50% { opacity: 0.35; } }",
    effortTransition: ".effort > svg { transition: opacity .15s linear, transform .16s steps(4); transform: translateY(4px); } .effort > svg.on { transform: translateY(0); }",
    fabClick: "#chat-fab.pi-tap svg { filter: drop-shadow(0 0 12px var(--accent)); }"
  },
  piMotion: {
    damp: 24,
    states: {
      thinking: (t) => ({ sx: 1 + Math.sin(t * 5) * 0.1, sy: 1 - Math.sin(t * 5) * 0.1, rot: 0, lw: 4.8, spark: 0.6 })
    },
    onClick: () => ({ sx: 1.2, sy: 0.82, rot: 0.12, lw: 5.4, spark: 1.0 })
  }
});
```

---

## 二、主题插件可替换能力完整清单

所有字段均为**局部覆盖（Deep Merge）**——未声明的字段自动回退到默认「深蓝（Deep Blue）」主题。

### 1. 色彩、光标与几何令牌槽位（`tokens.common` / `tokens.dark` / `tokens.light`）

| 分组 | 所属层级 | 可替换 CSS 变量 | 用途说明 |
| :--- | :--- | :--- | :--- |
| **几何圆角（形态）** | `tokens.common` | `--radius-sm` / `--radius` / `--radius-md` / `--radius-lg` / `--radius-pill` | 统一控制全站按钮、代码块、消息条、输入框、弹层、抽屉与进度条圆角（如全设 `0px` 实现锐角直角风格） |
| **滚动条（形态与配色）** | `tokens.common` / `dark` / `light` | `--scrollbar-size` / `--scrollbar-gap` / `--scrollbar-radius` / `--scrollbar-thumb` / `--scrollbar-thumb-hover` / `--scrollbar-track` | 全站滚动条粗细、圆角、滑块与轨道颜色；详见第 5 节 |
| **主题色与光标** | `tokens.dark` / `light` | `--accent` / `--accent-strong` / `--pi-spark` / `--accent-bg` / `--accent-ink` / `--accent-soft` / `--caret` | 主强调色、滑块渐变起点、π 微光、选中淡底、实心面文字、柔光外环与**输入框光标颜色（`caret-color`）** |
| **中性表面（可选）** | `tokens.dark` / `light` | `--surface-0` ~ `--surface-3`、`--border`、`--border-hover`、`--text`、`--muted`、`--user-bg`、`--code-bg` | 4 档画布/面板底色、描边、文字与代码块底色（如 TNO 的暗青 CRT 表面与日间机密档案纸） |
| **功能语义色（慎改）** | `tokens.dark` / `light` | `--green` / `--red` / `--yellow` 及对应 `-bg` / `-soft` / `--red-ink` | 成功、错误/停止、警示/`!!` 本地模式 |
| **毛玻璃（形态，可选）** | `tokens.common` | `--glass-filter` / `--glass-bg` | 输入区弹层等玻璃面的模糊与底色。基座在 `@media (hover: none) and (pointer: coarse)` 下把 `--glass-filter` 置为 `none`、把 `--glass-bg` 提到 97% —— 触屏设备一律不跑模糊。**主题要玻璃请引用这两个令牌，不要写死 `blur()`**，否则手机上收不到这个保护 |

### 2. 图标槽位（`icons`）

普通图标采用 `viewBox="0 0 24 24"` 纯内层 SVG 片段，自动继承 `stroke="currentColor"`。

| 图标分组 | 键名路径 | 说明与热替换范围 |
| :--- | :--- | :--- |
| **品牌核心 `π`** | `icons.pi` | `48×48` 视图盒：支持传统 `d` 路径字符串，也支持以 `<` 开头的**完整多层 SVG 徽标**（如 TNO 战术瞄准框 + 军工 `Π`） |
| **思考图标** | `icons.thinking` | `20×20` 视图盒：思考块标题左侧独立图标（`svg.tri`），**与 `<span class="tlabel">思考中…</span>` 彻底分离**，支持原地热替换 |
| **工具调用图标** | `icons.tool.{bash, read, write, edit, grep, find, ls, default}` | 消息流各类工具调用行左侧图标，支持原地热替换 |
| **思考强度（电池）** | `icons.effort[0..6]` | 右下角思考强度按钮与滑块面板的 7 档图标数组（`off` ~ `max`），切主题时自动重绘 |
| **计划模式双态** | `icons.ui.planOff` / `icons.ui.planOn` | 计划模式关闭（默认列表勾）/ 开启（默认只读锁）双态图标 |
| **指令三态** | `icons.bang.m0` / `m1` / `m2` | 输入区左上角感叹号按钮（普通 `>_` / `!` / `!!`） |
| **输入区操作** | `icons.refresh` / `compact` / `steer` / `queue` / `send` / `stop` / `terminal` / `perm` / `model` | 输入区上下两排与主行全部操作图标 |
| **通用 UI** | `icons.ui.{arrowLeft, arrowDown, moreV, process, attach, image, doc, plus, x, sun, moon}` | 顶栏、附件、菜单与日/夜间切换图标。其中 `process` 是**过程展示框**那一行唯一的缩略图标（整个按钮只有它 + `×N` 计数，无文字标签、无右侧箭头），未提供时回退到深蓝底座默认值；默认是 24 视图盒的「步骤时间轴」线稿（竖轴 + 三个节点 + 递减文本行），读作"这一轮的过程记录"；回合进行中的动效见 `animations.processIconRunning` |
| **工具执行状态** | `icons.ui.toolOk` / `toolError` / `toolRunning` | 工具行右侧的执行情况标记：成功勾、失败叉、运行点。`toolOk` / `toolError` 给 24 视图盒内层图形（核心包成 15px 描边 `svg.ic`）；`toolRunning` 给**整段标记**，默认 `<span class="pulse"></span>` 呼吸点，可换成 `<svg>…</svg>`（扫描线、沙漏、自转环等）。已渲染的工具行由 `applyThemeIcons()` 按 `data-tool-status` 原地热替换 |
| **文件类型** | `icons.file.{image, code, data, database, archive, audio, video, word, sheet, slides, pdf, text, font, exec, generic}` | 附件与助手文件卡片的扩展名图标 |
| **模型厂家** | `icons.models.{openai, anthropic, google, deepseek, kimi, nvidia, perplexity, minimax, qwen, glm}` | 模型列表与当前模型按钮中的矢量厂家图标 |


### 3. CSS 动效槽位（`animations`）

| 动效槽位键名 | 目标选择器 | 控制范围 |
| :--- | :--- | :--- |
| `thinkingIcon` | `details.thinking.streaming summary .tri` | **流式「思考中…」左侧图标**的独立动态效果 |
| `thinkingLabel` | `details.thinking.streaming summary .tlabel` | **流式「思考中…」文字**的独立动态效果 |
| `thinkingToggle` | `details.thinking summary .tri` / `[open]` | **静态「思考」块点击展开/收起时**左侧图标的动态效果（默认顺时针旋转 90°） |
| `processIconRunning` | `.process-box.active .process-toggle .ic` | **回合进行中**过程块图标（`icons.ui.process`）的动效。`.process-box.active` 在回合未结束时存在，`agent_settled` 后自动摘掉。默认实现是三步节点依次亮起；主题给了这个槽位就完全接管，基座不再挂 `theme-default-process-motion` |
| `toolIconRunning` | `details.tool-exec.running summary .ic` | **工具调用执行中**左侧工具图标动效 |
| `toolIconDone` | `details.tool-exec.ok / .error summary .ic` | **工具调用完成/失败**左侧工具图标动效 |
| `toolPulse` | `.status .pulse` / `.tm-item.running .st` | 工具右侧运行点与终端运行点脉冲动效 |
| `effortTransition` | `.effort > svg` / `.effort > svg.on` | **右下角思考强度电池图标**等级切换动效 |
| `fabIdle` ~ `fabTool` | `#chat-fab.st-{idle,waiting,thinking,generating,tool}` | `π` 5 种运行状态的 CSS 滤镜/微光/动效 |
| `fabClick` | `#chat-fab.pi-tap` | **点击 `π` 图标瞬间**的 CSS 动效（持续约 460ms） |
| `compactBusy` | `#btn-compact.busy` | 压缩上下文进行中动效 |
| `sendReady` | `#btn-send.ready` | 输入框有内容可发送时的发送图标动效 |

### 4. `π` 物理阻尼引擎钩子（`piMotion`）

除 CSS 动效外，插件可直接接管 `π` 的 rAF 指数阻尼运动引擎：
- `piMotion.damp`：正数，控制 `π` **多个形态之间切换的阻尼速度**（默认 `12`；数值越大如 `24~26` 切换越凌厉机械，越小越柔和弹性）。
- `piMotion.states.{space, thinking, tool, loading}(t, defaultVal)`：返回 `{ sx, sy, rot, lw, spark }`，控制**每个形态内部的连续运动轨迹**。
- `piMotion.onClick(cur, state)`：返回点击瞬间的物理冲击向量 `{ sx, sy, rot, lw, spark }`，随即由阻尼引擎自然回弹。

---

### 5. 滚动条槽位（`tokens.common` / `tokens.dark` / `tokens.light`）

全站滚动条（消息列表、代码块、表格、抽屉、终端、主题网格预览…）都由六个令牌驱动，主题插件覆写这六个变量即可换肤，**不需要写任何 `::-webkit-scrollbar` 规则**。

| 令牌 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--scrollbar-size` | `11px` | 轨道粗细；横向滚动条用同一数值作为高度 |
| `--scrollbar-gap` | `3px` | 滑块与轨道之间留的透明缝，实际可见粗细 = `size - 2 * gap` |
| `--scrollbar-radius` | `var(--radius-pill)` | 滑块圆角。主题把 `--radius-pill` 设成 `0px` 时这里自动变方角，也可单独覆写 |
| `--scrollbar-thumb` | `var(--border-hover)` | 滑块常态颜色 |
| `--scrollbar-thumb-hover` | `var(--accent)` | 悬停/拖动中的滑块颜色 |
| `--scrollbar-track` | `transparent` | 轨道底色（可用半透明色做"凹槽"效果） |

实现约定（引擎侧，主题只需知道能用）：

- Chromium 走 `::-webkit-scrollbar` 系列伪元素，滑块用 `border: var(--scrollbar-gap) solid transparent` + `background-clip: padding-box` 做出内缩缝，因此圆角和内缩同时成立。
- 没有 `::-webkit-scrollbar` 的引擎（Firefox）走标准属性 `scrollbar-width: thin` + `scrollbar-color`，此时只有颜色可换、圆角与内缩不生效。两套机制用 `@supports not selector(::-webkit-scrollbar)` 隔开，不会互相覆盖。
- 这是**全局元素级**样式，主题如果还想做特殊效果（斜纹滑块、发光轨道、扫描线），可以继续在自己的 `css` 里写更具体的选择器（如 `.codeblock pre::-webkit-scrollbar-thumb`），但要注意 `:hover` 必须写在 `@media (hover: hover)` 内（架构红线），且不得引入裸色值以外的横滚布局改动。

```js
tokens: {
  common: {
    // TNO 风格：方角细杆 + 悬停转电光青
    "--scrollbar-size": "10px",
    "--scrollbar-gap": "2px",
    "--scrollbar-radius": "0px",
    "--scrollbar-thumb": "var(--border-hover)",
    "--scrollbar-thumb-hover": "var(--accent)",
    "--scrollbar-track": "transparent",
  }
}
```

---

## 二·补、小组件槽位（`widgets`）

| 槽位 | 取值 | 说明 |
| :--- | :--- | :--- |
| `widgets.thinkSelector` | `"slider"`(默认) / `"chip"` / `"vernier"` / `"bars"` / `"arc"` / `"hex"`，或 `{ type: "custom", render(ctx) }` | 思考强度弹层的控件形态。内置预设提供六种完全不同的交互语言；自定义渲染器通过 `ctx` 拿到 `container / levels / initialIndex / colors / icons / onPreview / onCommit / onCancel`，返回可选 cleanup 函数。可用 `PiThemeEngine.getSchema().widgetSlots` 查询 |
| `icons.effortColors` | 7 项颜色数组 | 小组件与强度图标的逐档配色；未定义回退默认色阶 |
| `icons.effortWidths` | 7 项数字数组 | 强度图标的逐档描边宽度 |

> `ctx.levels` 只含当前模型**支持**的档位，可能少于七档（例如 `off`/`minimal` 映射为 `null` 的模型只有五档）。自定义渲染器必须按档位 id 取名字与配色，不能按下标套固定七段代号——那样会把最左的「低」显示成 `OFF`。

> 6 个内置预设：`slider` 滑轨；`chip` 神经芯片突触扩散；`vernier` 精密游标刻度尺；`bars` 阶梯能量柱；`arc` 轨道扇形仪表盘；`hex` 反应堆六边形蜂巢。它们只吃主题令牌，因此任何主题都能直接切换形态而不改核心。

---

## 三、运行时引擎 API 速查

- `PiThemeEngine.register(plugin)` / `unregister(id)` / `use(id, save = true)`
- `PiThemeEngine.list()` / `getActive()` / `validate(plugin)` / `getSchema()` / `syncMode()`

---

## 四、v2.3 扩展槽位：三态多图标权限系统

- **图标槽位**：`icons.permModes.{strict, ask, allow}`（分别对应「严格只读盾牌锁 / 询问盾牌 / 全放行闪电盾」，向下兼容旧 `icons.perm`）
- **切换动效槽位**：`animations.permTransition`（目标选择器 `.perm-ic > svg` 与 `.perm-ic > svg.on`，控制三态图标切换时的缩放、旋转或步进动效）

## 五、主题菜单与制作包

- 每个主题的静态卡片从自己的 `icons.pi` 渲染；没有定义时继承默认 π 造型。颜色跟随该主题当前昼夜模式的 `--accent`，不使用 `piMotion`。
- `icons.ui.themeEdit` / `icons.ui.themeAdd` / `icons.ui.themeDelete` 分别替换菜单里的编辑图标、新建加号与划出后的删除图标，和计划菜单等处的图标彼此独立；可用 `PiThemeEngine.getSchema().uiIconSlots` 查询。
- 删除按钮是菜单结构的一部分（24×24 线稿，`currentColor`），主题只能换造型，不能改变它的出现方式与确认流程。
- 两个按钮只导出制作包，不切换、修改或安装主题。编辑包额外带有所选插件的配置快照；钩子函数以 `source` 字段存放，下载服务不会执行这些源码。
- 卡片静止时只显示 π 徽标与主题名；**只有向右划**（手指向右拖）才会露出操作轨道（`.theme-actions`），轨道固定在卡片左侧，里面是「编辑」与「删除」两个按钮，删除永远在最外侧。向左划不揭示任何东西：轨道已开时它把卡片收回，未开时只是阻尼回弹后恢复原状。
- 删除是两段式确认：第一次点击变成「确定？」（4 秒内不再点按则自动收回），第二次点击才真正删除。删除写入 `localStorage["pi-theme-hidden"]`，脚本主题重新加载也不会复活；菜单末尾出现「恢复已删除的主题」可一键找回。
- 默认深蓝是回退底座，轨道里只有「编辑」，不提供删除。

> 扩展名 → 分类键的映射表 `FILE_EXT_CAT`（以及无扩展名文件名的 `FILE_NAME_CAT`，如 `Makefile`、`.gitignore`）内置在 `frontend/src/theme/defaultTheme.ts`；主题只能替换每个分类键的图标造型，不能改判定逻辑。未收录的类型才落到 `generic`（带问号的文档）。`file:` 链接的类型按**路径里的真实文件名**判定，链接文字只作为显示名。

---

## 六、过程展示框（process box）样式钩子

一条用户消息下的内容按时序交替排列为「过程块 / 正文 / 过程块 / 正文…」。过程块承载当回合的思考、工具调用、上下文压缩、计划与协作问答节点；正文段承载模型写出的文字。**主题只能改外观，不能改变结构、顺序与开合语义。**

### 1. 结构选择器（只读契约）

| 选择器 | 含义 |
| :--- | :--- |
| `.turn > .process-box` | 一个过程块；同一条用户消息下可能有多个 |
| `.turn > .assistant-bubble` | 一段正文；与过程块按时序交错 |
| `.process-toggle` | 过程块那一行唯一的按钮（**无文字标签、无右侧箭头**，只有 `icons.ui.process` 图标 + `×N` 计数） |
| `.node-slot` / `.node-inner` | 过程节点的动画槽与真实挂载点；主题样式请写在 `details.thinking` / `details.tool-exec` / `details.compaction-card` / `details.plan-card` 等既有选择器上 |
| `.process-window` | 节点区：左竖线与缩进**恒常存在**（避免展开时位移），展开态只把竖线换成 `--accent` |
| `.process-box.expanded` | 用户手动展开；展开**不改变任何元素位置**（按钮不动、节点不右跳） |
| `.process-box.active` | 回合还在进行。主题可把它当状态钩子（图标动效、计数高亮、扫描线等） |
| `.process-box.done` | 回合已结束，节点全部上移收起，只剩那一行按钮 |

### 2. 可替换的部分

- **图标**：`icons.ui.process`（24 视图盒内层线稿）。这是过程块唯一的视觉标识，应做得极简；未定义时回退到深蓝底座的「步骤时间轴」（竖轴 + 三个节点 + 递减文本行）。
- **活跃动效**：`animations.processIconRunning`，选择器 `.process-box.active .process-toggle .ic`。回合未结束时基座会挂 `.process-box.active`，`agent_settled` 后摘掉。基座默认实现是图标子元素依次亮起（`theme-default-process-motion`），主题只要提供了这个槽位就完全接管，例如 TNO 用 `steps(1, end)` 让三个方节点硬切点亮：

```js
animations: {
  processIconRunning: `
    .process-box.active .process-toggle { color: var(--accent); }
    .process-box.active .process-toggle .ic .tno-step { animation: tno-process-step 1.5s steps(1, end) infinite; }
    @keyframes tno-process-step { 0%,100% { opacity: .35; } 33% { opacity: 1; } }
  `,
}
```

  动效只在 `.active` 时播，收工后不再耗帧；`prefers-reduced-motion: reduce` 下基座默认动效自动关闭。
- **外观**：`.process-box` 本身**无背景、无边框、无内边距**，只为不打断正文阅读节奏。主题若要加装饰，请只在 `.process-window` / `.process-box.expanded` / `.process-toggle` 上做，并遵守 `@media (hover: hover)` 悬停红线与去气泡化原则；**任何装饰都不得让展开/收起产生位移**。
- **节点样式**：思考块、工具行、压缩卡、计划卡在框内的紧凑几何（`padding: 4px 0` / `min-height: 36px` / `gap: 6px`）由核心给出；主题可覆写，但不得改变「节点默认收起、点击展开」的行为。

### 3. 不可替换的部分

- 滑动窗口（流式期间只露最近 3 个节点）、入场与上移淡出的 0fr/1fr 槽位动画、展开/收起的独立性、`agent_settled` 后自动收起、`prefers-reduced-motion: reduce` 下零过渡——这些是引擎行为，不提供动效槽位，也不接受主题接管。

---

## 七、聊天背景槽位（`.theme-backdrop`）

聊天区留了一层**空背景容器**给主题当壁纸。基座不给它任何视觉，主题不激活时它 `display: none`，零渲染零开销。

### 1. 结构（只读契约）

`ChatFlow` 在内容层之前挂出固定五层，顺序即景深顺序：

```html
<div class="theme-backdrop" aria-hidden="true">
  <span class="theme-bg-base"/>     <!-- 最远：星云/纸底 -->
  <span class="theme-bg-far"/>      <!-- 远景图案 -->
  <span class="theme-bg-near"/>     <!-- 近景图案 -->
  <span class="theme-bg-grain"/>    <!-- 微颗粒 -->
  <span class="theme-bg-vignette"/> <!-- 暗角 -->
</div>
```

- 基座只保证：槽位存在、`pointer-events: none`、`overflow: hidden`，且排在内容层之前。压层**只靠 DOM 顺序**：槽位与 `.messages` 都是 `z-index: auto`，`.messages` 额外带 `position: relative`。
- **两个坑都踩过，别再写**：
  - 给 `.messages` 正 `z-index` —— `.composer` 带 `backdrop-filter`，本身是层叠上下文，`.ct-pop` 的 `z-index: 40` 出不去，输入区弹层会被聊天内容盖住（模型列表点不到）。
  - 给槽位负 `z-index` + `.chat-area { isolation: isolate }` —— 那会把 `.chat-area` 变成隔离合成组，输入区高度一变（队列面板展开/收起）整组重新栅格化，手机上表现为屏幕狂闪。
- 主题激活方式只有一句：`[data-theme-plugin="ID"] .theme-backdrop { display: block; }`，然后自己给五层定位、尺寸、配色、动效。
- 五层是**约定而非枚举**：用不到几层就写 `display: none`，多余装饰请复用既有层，不要往槽位里塞节点。

### 2. 视差变量（基座写入，主题只读）

`useBackdropParallax` 监听滚动，把 `scrollTop` **直接**映射成三个位移变量写进槽位根节点。没有 `requestAnimationFrame`，没有阻尼、缓动或限速：滚得快背景就走得多，手感跟手。

| 变量 | 含义 | 用法 |
| :--- | :--- | :--- |
| `--bg-px-base` | 底层正弦漂移（±26px，随滚动位置） | `transform: translate3d(0, var(--bg-px-base, 0px), 0)` |
| `--bg-px-far` | 远景位移 = `-scrollTop × 0.055`，周期 560 | 同上，配 `mask-size: 560px 560px` |
| `--bg-px-near` | 近景位移 = `-scrollTop × 0.12`，周期 680 | 同上，配 `mask-size: 680px 680px` |

约束（基座已实现，主题不得假设更强）：

- 位移**只允许走 `transform`**，不得用 `top`/`background-position` 逐帧改动，那会触发布局与重绘。
- 平铺周期必须和 `mask-size` 一致，且远/近互质；图层要向下溢出整整一个周期（`bottom: -560px` / `-680px`），否则无限滚动会露底边。
- 不滚动时基座没有任何回调在跑（没有 `requestAnimationFrame`）；`prefers-reduced-motion: reduce` 或槽位 `display: none` 时三个变量全部缺省——所以主题里每个 `var()` 都要给兜底值，并额外写一条 `reduce` 规则关掉自己的动画。
- 常驻动画请只动 `opacity`，别动 `filter`：`filter` 会迫使压在上面的毛玻璃（顶栏/输入区/弹层都有 `backdrop-filter`）每帧重新采样。
- **别给大面积图层加 `mix-blend-mode`**：混合会把整组拉进离屏缓冲重新栅格化，聊天区一直在动，手机上就是频闪。颗粒层 TNO 现在只用低不透明度噪点，不混合。
- **常驻动画在触屏设备上默认别挂**：`@media (hover: hover)` 包住它。触屏背后每动一层，压在上面的玻璃就得重新采样。
- 主题侧禁止用 `scroll` 事件自己做视差，滚动只有一处真相。

### 3. 单套矢量、双意呈现（TNO 的做法）

同一套内联 SVG 当 `mask-image`（同时写 `-webkit-mask-image`）用，**暗亮不换图，只换填充**：暗色铺冷青→暖白星光渐层，读作深空星轨；亮色把填充换成深青墨水、降透明度，并给底层加 `filter: invert(1) hue-rotate(175deg) saturate(0.75) opacity(0.55)`，同一批曲线立刻变成档案纸上的数学函数图。曲线、虚线坐标轴、`+` 十字极值点一次写好，两套语义共享，不存在第二份资源。

`frontend/test/themeEngine.test.ts` 会守住这条：遮罩 `data:` 载荷去重后必须只有 2 个（远/近各一），且亮色规则里不得再出现 `mask-image`。
