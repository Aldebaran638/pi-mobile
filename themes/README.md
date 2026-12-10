# Pi Mobile 主题/素材包

这个目录放**可替换的 UI 素材包(主题)**。app.js 内置一套默认图标;你可以写自己的主题文件,覆盖整套或其中任意一个图标。像装插件一样:在 `index.html` 里加载哪个文件,就用哪一套。

## 怎么切换

`web/index.html` 里有两类主题加载位：

1. **内置主题外置文件**（`app.js` 之前）：森翠/琥珀/暮紫/TNO·1962 已按「一主题一文件」外置为 `themes/<id>.js`，各自向 `window.PI_THEME_PLUGINS_QUEUE` 入队，app.js 启动时统一注册（划走隐藏与会话内找回语义与原来内置时完全一致）。删掉对应 `<script>` 行 = 该内置主题下线。
2. **自定义主题**，两种方式任选：
   - `app.js` 之前一行 `window.PI_THEME`（如 `themes/demo.js`）——单槽位，只支持一个，取消注释即启用；
   - `app.js` 之后的自注册 IIFE（如 `themes/tno-neural-1962.js`）——`PiThemeEngine.validate()` 后 `register()`，可多套并存。

内置默认主题（深蓝）不在此目录，仍内嵌于 `web/app.js` 的 `DEFAULT_THEME`（引擎回退底座）。

## 主题契约

一个主题文件就是一个普通脚本,定义 `window.PI_THEME`:

```js
window.PI_THEME = {
  name: "我的主题",
  icons: {
    tool: {
      bash:  '<path .../>',   // 执行命令 (默认: 终端 >_)
      read:  '<path .../>',   // 读文件 (默认: 书)
      write: '<path .../>',   // 写文件 (默认: 文件+)
      edit:  '<path .../>',   // 编辑 (默认: 扳手)
      grep:  '<path .../>',   // 搜索 (默认: 放大镜)
      find:  '<path .../>',   // 定位 (默认: 定位镜)
      ls:    '<path .../>',   // 列目录 (默认: 列表)
      default: '<path .../>'  // 未知工具兜底 (默认: 扳手)
    },
    pi:      'M10 15Q24 12 38 13.5...',   // π 核形状 (48 视图盒的 d 数据, 不是 SVG)
    bang: { m0: '<path .../>', m1: '<path .../>', m2: '<path .../>' },  // 指令模式三态
    refresh: '<path .../>',               // 刷新
    compact: '<path .../>',               // 压缩上下文
    steer:   '<path .../>',               // 转向
    queue:   '<path .../>',               // 排队
    send:    '<path .../>',               // 发送
    stop:    '<path .../>',               // 停止(发送态切走时)
    terminal:'<path .../>',               // 终端按钮
    perm:    '<path .../>',               // 权限盾按钮
    model:   '<path .../>',               // 模型芯片按钮
    effort:  ['<path .../>', '…']         // 思考强度 7 档内层 path 数组(逐档描边色/线宽由 app 提供, 主题只换形状)
  }
};
```

## 规则

- **深度合并**:只写你想覆盖的。没写的自动用默认。比如只给 `icons.tool.edit`,其它全用默认。
- **图标 = SVG 内层内容**:就是 `<path>`/`<circle>` 这些,不要带 `<svg>` 外壳。app.js 会用 `I()` 包上 24 视图盒、stroke=currentColor、22px(工具图标 16px)。
- **π 特殊**:它是 48×48 视图盒,引擎对**整个 SVG**做变换(呼吸/倾斜/发光点)。你只需给 `<path>` 的 `d` 数据字符串,不需要 `<svg>`。换任何形状都能跑(引擎不关心具体路径)。
- **颜色**:图标用 `currentColor`,跟随主题色/文字色。想固定颜色就在 path 里写死 `fill`/`stroke`。
- **注意**:输入区图标若是动画(比如压缩按钮的四角旋转),自定义后动画可能失效(默认动画依赖特定 class 结构)——这是预期的,自定义图标是静态的。

## 想加颜色/文案主题?

颜色已经有三档令牌(`--accent` 等),可以用 JS 改 `document.documentElement.style`。文案("思考"/"思考中…")目前在 app.js 里,需要的话以后纳入主题。本契约先覆盖**图标/π/输入区按钮**这些视觉素材。


## icons.models — 模型厂家图标

`models` 是对象映射(厂家键 → 内层 `<path>`): `openai` / `anthropic` / `google` / `deepseek` / `kimi` / `nvidia` / `perplexity` / `minimax`。
按 provider/id/name 关键字匹配; 未命中回退通用芯片图标。厂家图标以 `fill: currentColor` 渲染(描边被禁用)。

内置默认主题下, 有官方标识的厂家(openai / anthropic / google / deepseek / kimi / minimax / qwen / glm / hunyuan / meta)
直接用 `web/icons/providers/<name>-96.png`: 单色 PNG 当 CSS `mask`, 颜色走 `currentColor`, 所以昼/夜与选中态自动跟随。
**只要主题改写了某个厂家的 `models` 值, 该厂家就回到主题的线稿**(与内置默认值逐字比较, 相同视为没改)。
