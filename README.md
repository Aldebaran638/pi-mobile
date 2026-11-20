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
     与 TUI 中 Ctrl 行为一致;「停止」= abort

## 前端质量标准(真机验证)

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
手机 PWA (web/)                服务器 (server.mts)              pi 源码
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

- `ws-test.mjs` — 后端全链路冒烟:开会话 → 流式对话(工具调用)→
  恢复历史会话。
- `logic-test.mjs` — **前端逻辑级 E2E**(jsdom + 真服务器 + 真模型 + 真
  WebSocket):启动→主页→逐层浏览目录→会话列表→新会话→发 prompt→
  流式工具卡片与助手回复→模型菜单/思考级别→返回主页→恢复当前这个
  对话的历史(断言消息/工具卡片数量,且**工具卡片必须非空**:头部有
  文本、body 存在)。已全绿通过。
- `e2e-test.mjs` — puppeteer 手机视口(390×844)渲染级 E2E,输出各屏幕
  截图到 `/tmp/shots/`。注意:本机的 WSL 内核(6.18.33.2-microsoft-standard-WSL2)
  对 Chrome 网络服务的出站 TCP 存在挂起缺陷(curl/Node/Python 均正常,
  仅 Chromium 网络连接无法建立),故本机上用 logic-test 代替;
  在有正常 Chrome 的机器上可用它做视觉验证。
- **真机手机验证**(已完成)——通过 ADB 无线调试 + `adb reverse tcp:4780`
  在手机 Chrome 里实际使用本 App,截图确认:主页/目录浏览/会话恢复/
  流式思考与文本/转向排队/模型菜单/思考级别/Markdown 表格与行内代码/
  工具卡片(头部⚡+参数+✓/✕ 状态、输出 body、长输出折叠)。验证过程中
  抓到并修复了两个只在真机渲染时暴露的 bug:
  1. `makeToolCard` 创建了 head/body 但从未 `card.append(head, body)`,
     工具卡片全部是空壳 2px div(jsdom 只数元素个数,发现不了);
  2. `.messages` 是 flex 列容器,工具卡片作为 flex item 默认
     `flex-shrink:1` 且 `overflow:hidden` 把最小高度清零,历史超长时
     flex 布局把卡片压成 1.7px 细线——已加 `.messages > * { flex: none }`。

```bash
node ws-test.mjs      # 后端冒烟
node logic-test.mjs   # 前端逻辑 E2E(jsdom)
WSLOG=1 node logic-test.mjs   # 带 WS 消息日志
SRVLOG=1 bash run.sh          # 服务器请求日志
```

## 文件

```
server.mts            服务器(HTTP + WS + pi SDK 桥接)
run.sh                启动脚本(pi-stable tsx + 环境复刻)
web/                  PWA(index/app.js/styles/manifest/sw/图标)
make-icons.mjs        图标生成(无依赖 PNG 编码器)
ws-test.mjs           后端冒烟测试
logic-test.mjs        前端逻辑级 E2E(jsdom, 无额外浏览器依赖)
e2e-test.mjs          前端渲染级 E2E(需 puppeteer + Chrome, devDependency)
```

环境变量:`PI_MOBILE_PORT`(默认 4780)、`PI_MOBILE_HOST`(默认 0.0.0.0)、
`PI_MOBILE_NO_AUTH`、`PI_STABLE`(pi-stable 路径,默认
/home/aldebaran/apps/pi-stable)。
