# pi mobile

手机上操控 [pi](/home/aldebaran/apps/pi-stable) 编码代理的 PWA。
在 WSL 里跑一个小型 Node 服务器,直接复用 `~/apps/pi-stable`(pi 正式发布树,
与 `pi` 命令行同一份源码、同一个 tsx 启动方式),浏览器(手机)通过
HTTP + WebSocket 看到 pi 的全部行为:流式文本、思考过程、工具调用与输出、
压缩、重试、排队转向,并且可以**按目录选择、恢复任意历史会话**继续聊。

## 快速开始

```bash
cd ~/workspace/mobile-app
npm install          # 只需 ws(首次)
bash run.sh          # 启动服务器
```

启动后终端会打印:

```
local:  http://127.0.0.1:4780/
lan:    http://172.23.20.117:4780/
token:  5dac13...    (保存在 ~/.pi-mobile/token)
```

手机(与 WSL 宿主 Windows 在同一网络)打开:

```
http://<Windows宿主机局域网IP>:4780/?token=<token>
```

> WSL2 说明:Windows 11 会自动把 WSL2 的 localhost 端口转发到 Windows 宿主,
> 所以手机直接用宿主机的局域网 IP 即可。查宿主 IP:Windows 上 `ipconfig`。

手机浏览器菜单 → **添加到主屏幕**,即可像 App 一样图标启动(离线壳由
service worker 缓存,manifest 已配好)。

## 功能对照需求

1. **选择 WSL 工作目录** — 主页「选择工作目录」逐层浏览 WSL 文件系统
   (含 `/mnt/c` 等),也可在地址栏直接输入路径;最近使用的目录会记住。
2. **按目录恢复历史会话** — 每个目录的历史会话列表(来自
   `~/.pi/agent/sessions/`),以及「全部历史会话」跨目录全局列表;
   点任意会话即在手机端继续对话,历史消息(含工具调用、思考、压缩摘要)
   完整回放。
3. **pi 的全部行为在 App 中显现** — 服务器把 `AgentSession` 的每一个事件
   原样转发:
   - 文本流式输出(带光标)、思考块(可折叠)
   - 工具卡片:bash/read/write/edit/grep/find/ls,含参数、流式输出、
     edit 的 diff 着色、错误标红、退出码
   - `!!` bash 直执行、压缩(compaction)、自动重试、转向/跟进队列横幅
   - 模型切换(菜单里选可用模型)、思考级别(off…max)、手动压缩
   - 流式时发消息 = 转向(steer),「排队」按钮 = 跟进(followUp),
     与 TUI 中 Ctrl 行为一致;「停止」= abort(真实发送 abort 消息)
4. **任何网络下可达(ZeroTier 纯内网)** — 手机与电脑加入同一 ZeroTier
   网络;Windows 宿主机用 `netsh interface portproxy` 把 4780 转到 WSL
   的 NAT 地址(`windows-portproxy.ps1` / `portproxy-4780.bat` 一键配置),
   手机直接访问 `http://<windows-zerotier-ip>:4780/?token=...`。
   5G/酒店/公司 WiFi 均可,不走公网。前提:电脑开机 + WSL 运行中 +
   `bash run.sh` 活着;ZeroTier 需在手机保持后台常驻(电池优化无限制)。
5. **移动端 UI 优化** —
   - 思考块默认收起,展开后标题栏吸顶(sticky),长思考可边读边滚;
   - 上滑即脱离吸底(触摸/滚轮意图检测),浮出「回到底部」按钮,
     点击或滚回底部才重新跟随;
   - 顶栏上下文占用指示(进度条+百分比,`session.getContextUsage()`,
     绿/黄/红三档,压缩后可知时显示);
   - 「命令模式」按钮三态切换:`>_`(普通,灰)→ `!`(主色,输出喂模型)
     → `!!`(绿色,只记日志不喂模型)→ 还原;状态只在按钮上呈现,
     不往输入框写入任何字符,发送时以独立的 `bang` 字段传给服务器;
   - **Enter = 换行,发送只走按钮**(发送/转向/跟进),与手机键盘习惯一致。

## 前端质量标准(真机验证)

- **思考块默认收起**:assistant 流式与历史回放都不自动展开思考;
  展开后 `details summary` 吸顶(`position: sticky`),长思考边读边滚。
- **吸底意图检测**:不再按「距底 90px」判断,改为 touch/wheel/scroll
  delta 检测用户主动上滑,立即解除跟随;「回到底部」按钮浮动于输入框
  上方,滚回底部或点击后自动隐藏。
- **上下文占用指示**:`session.getContextUsage()` 由服务器放进 state
  广播,前端零计算;进度条 ok(<80%) / warn(80–95%) / danger(>95%)
  三档着色,未知时(压缩后无 usage)隐藏。
- **命令模式按钮三态**:`>_` 终端提示符(灰)→ 单叹号(主色蓝,
  输出喂模型)→ 双叹号(绿色,只记日志不喂模型)→ 还原。输入框
  边框随模式变色作辅助提示,但永不插入字符;手动输入 `!`/`!!` 前缀
  仍然有效(与 TUI 同一解析路径)。
- **Enter 换行 / 按钮发送**:textarea 原生换行,无 keydown 劫持;
  发送/转向/跟进三个按钮是仅有的发送入口。
- **停止按钮真修复**:流式中点红色按钮真实发送 `abort`(此前从未发过,
  只走了普通发送路径);bash 运行时点它发 `bash_abort`。
- **纯 SVG 图标体系**:`I()` 函数 + `ICON` 映射,24 viewBox、
  stroke=currentColor、圆角端点;所有操作图标不用 emoji。
  工具卡片按工具名映射图标(bash=终端、read=书本、write=文件+、
  edit=铅笔、grep=搜索、find=定位、ls=列表),默认=组件。
- **状态指示器占位恒定**:运行中=呼吸圆点、成功=对勾、失败=叉,
  三种状态尺寸与布局占位一致,不挤动内容。
- **composer 固定高度零跳变**:发送/停止按钮原位切换(innerHTML
  替换 SVG),转向/排队按钮空间常驻占位(空闲时 opacity 0),
  流式时淡入——任何状态切换都不推动布局。
- **排队横幅覆盖式浮层**:position absolute 盖在消息区顶部,
  不占布局空间。
- **toast 取代 alert**:顶部浮动 toast 3s 自动消失,错误红色;
  破坏性操作(清上下文/切模型/压缩)保留 confirm。
- **触控与可达性**:所有图标按钮 44px 点击区、aria-label + title、
  `:focus-visible` 焦点环、Esc 关闭菜单。
- **软换行无横向滚动**:路径栏、消息正文、工具输出全部 word-break,
  中文长文本安全。
- **文本可拖选复制**:聊天正文、工具输出、代码块显式 user-select: text;
  代码块复制按钮固定盒尺寸,对勾替换不挤动块头。
- **滚动区浮动滚动条**:5px 透明轨道,不占布局空间。
- **空/加载/错误全覆盖**:图标+文字居中空状态、呼吸圆点加载、
  错误标红+toast。
- **元信息降噪**:只显示模型名,不再显示 "0 tokens · $0.000000"。

真机验证记录(ADB 截图):
- phone39/phone40/phone41 — 修复工具卡片空壳与 flex 压缩后,
  362 张历史卡片全部 72px 正常渲染,终端图标/书本图标/对勾/内联代码
  全部显示。
- nui3 — 主页:文件夹/归档 SVG 图标、chevron 徽章、绿色连接点。
- nui4 — 聊天页:SVG 终端工具卡+绿色对勾、思考块、干净元信息、
  渐变上箭头发送按钮。
- nui5/nui6 — 流式全周期:发送→红色停止按钮原位替换+转向/排队按钮
  淡入→完成→上箭头复原+思考 chevron 可见+回复渲染,布局零跳变。

## 架构

```
手机 PWA (frontend/dist)       服务器 (server/server.mts)              pi 源码
  │  HTTP /api/*  ←────────────┼── 目录浏览/会话列表/打开会话     │
  │  WS /ws?token=  ◄──────────┼── 订阅 AgentSession 事件广播     ├── createAgentSession()
  │     prompt/abort/model/... ─┼──► session.prompt() 等          │    (同一 tsx + tsconfig,
  └─────────────────────────────┴──────────────────────────────────┘     与 pi CLI 完全同源)
```

- `run.sh` 复刻 pi launcher 的环境:`PI_CODING_AGENT_DIR`、私网代理
  bypass(局域网模型如 qwen-lan 必需)、`--require private-network.cjs`。
- 会话互斥:同一时刻只有一个活动会话(与 pi 单进程语义一致),切换目录/
  会话时旧会话被 dispose。
- 令牌鉴权:`~/.pi-mobile/token`,所有 /api 与 WS 都校验;
  `PI_MOBILE_NO_AUTH=1` 可关闭(仅限本机测试)。

## 测试

前端 UI 在 `frontend/test/`（vitest + jsdom）：chatReducer、sessionRouter、
transport、滚动锚定、过程框、队列 dock、会话卡、主题引擎、会话切换。
后端与 wire 层用仓库根的独立脚本：

- `test/ws-test.mjs` — 后端全链路冒烟：开会话 → 流式对话（工具调用）→ 恢复历史会话。
- `test/terminal-stream-test.mjs` — PTY 流式与关闭语义。
- `test/react-frontend-browser.mjs` — 真实 Chromium 的端到端验收：流式/回放、
  滚动锚定、双会话草稿、主题切换、工具/bang 卡片、PWA 离线、移动端布局、
  `/api/android-shell` 与 `/api/theme-pack`。
- `run-test.sh` — 先构建前端，再在专用端口 4790 上拉起独立测试服务器，
  跑 ws-test + terminal-stream；用户的 4780 生产服务器全程不碰。

```bash
bash run-test.sh                     # 构建 + 隔离服务器 + 后端套件
cd frontend && npm test              # 前端 vitest
CHROMIUM_BIN=/path/to/chrome node test/react-frontend-browser.mjs   # 真实浏览器验收
SRVLOG=1 bash run.sh                 # 服务器请求日志
```

端口约定：**4780 = 生产（手机在用，永不跑测试）**，测试用隔离端口（默认 4790）。

## 文件

```
server/server.mts     服务器(HTTP + WS + pi SDK 桥接)
run.sh                启动脚本(pi-stable tsx + 环境复刻)
run-test.sh           一键测试(构建前端 + 隔离服务器 + 后端套件)
frontend/             Vite + React 前端(源码 src/，构建产物 dist/)
themes/               主题插件(运行时由 /themes 提供)
test/
  ws-test.mjs         后端冒烟测试
  react-frontend-browser.mjs  真实浏览器端到端验收
tools/
  make-icons.mjs      图标生成(无依赖 PNG 编码器)
win/
  portproxy-4780.bat      Windows 10 netsh portproxy 一键脚本
  windows-portproxy.ps1   同上的 PowerShell 版
```

环境变量:`PI_MOBILE_PORT`(默认 4780,生产)、`PI_MOBILE_HOST`(默认 0.0.0.0)、
`PI_MOBILE_TEST_PORT`(run-test.sh 用,默认 4790)、`PI_MOBILE_WEB`(`auto`/`react`,
都在 `frontend/dist` 未构建时拒绝启动)、`PI_MOBILE_NO_AUTH`、
`PI_STABLE`(pi-stable 路径,默认 /home/aldebaran/apps/pi-stable)。
