# 文件传输设计:上传(你→助手) + 下载(助手→你)

分支:`feat/file-transfer`。目标:手机能在 pi-mobile 里传文件(含图片)给助手,助手也能把文件发给你下载。pi 源码只读,全部改动局限在 `~/workspace/mobile-app/`。

## 一、上传(你 → 助手)

客户端选文件后,**所有文件统一落盘**到会话工作目录的 `uploads/` 子目录:`<cwd>/uploads/<文件名>`。然后分两类处理:

| 类型 | 落盘 | 进 prompt 的方式 | 说明 |
|---|---|---|---|
| 图片(png/jpeg/webp/gif) | ✓ | **同时**作为 `ImageContent{type:"image",data:base64,mimeType}` 传给视觉模型 | AI 的 read 工具读 png 是字节当文本(乱码),看不见;必须 ImageContent 进模型 |
| 非图片(txt/code/md/…) | ✓ | prompt 文本追加一句 `📎 用户上传了 uploads/xx,请读取处理` | AI 用自己的 read 工具读,不内联、不占 prompt token |

- **端上压缩(纯前端 canvas)**:图片读取后画到 canvas,缩到 ≤1024px(或 ≤1MB),`toDataURL('image/jpeg')` 拿 base64。不依赖任何库,pi 那套是 Node+sharp,手机端等价用 canvas。
- **张数上限 4(仅图片)**:界面带计数,超了 toast"最多 4 张"。这是视觉 token 预算的闸门,绝不静默丢图。文本文件不占 prompt,不受此限。
- **无 token 警告**:不做发送前的 token 预算提示(用户拍板)。
- **WS 载荷**:1MB 图 base64 ≈1.3MB,单条 WS 消息可接受。

## 二、下载(助手 → 你)——方案 A:`file:` 本地链接

pi agent 只会输出文本,没有原生"发文件"。约定:助手把文件写成 Markdown 链接 `[文件名](file:/绝对路径)`,客户端把这个**固定格式确定性解析**成下载按钮。

- **服务端端点** `GET /api/file?path=...&token=...`:
  - 复用现有 token 鉴权;
  - **只允许会话 cwd 内的路径**(防助手读到 `.env`/密钥、防路径穿越 `../`);
  - 读出文件字节,带 `Content-Disposition: attachment; filename=...` 下发;
  - 文件不存在 → 404。
- **客户端渲染**:`mdToHtml` 现在只认 `http(s)` 链接,扩展为也识别 `file:` 链接,渲染成下载按钮(文件名 + ↓ 图标),点击触发 `/api/file` 下载。
- **历史回看**:重开旧会话时,消息文本里的 `file:` 链接照样渲染成按钮;文件还在盘上就能下,被删了点了报"文件已不存在"。
- **大文件**:整块读下发(先不做流式)。

## 三、教 AI 发文件:systemPromptOverride(只影响 mobile pi)

- **不是 skill**:pi 的 skill 是按需调用(`/skill:name`),平时不进上下文,不适合"每次都教"。
- **机制**:pi 系统提示由 `DefaultResourceLoader` 加载,其选项 `systemPromptOverride?: (base) => string` 能在标准系统提示后**追加**一段。
- **落点**:移动端服务端 `server.mts` 里建 session 时,自己 `new DefaultResourceLoader({cwd, agentDir, settingsManager, systemPromptOverride: (base) => base + FILE_SEND_INSTRUCTION})`,`await reload()`,再传给 `createAgentSession({..., resourceLoader})`。
- **常量** `FILE_SEND_INSTRUCTION` 写在 `server.mts`,内容:
  ```
  【给用户的文件】当你想让用户下载某个文件时,输出一行 Markdown 链接
  `[文件名](file:/绝对路径)`,客户端会渲染成下载按钮。
  用户上传的文件保存在工作目录的 `uploads/` 子目录,你可以直接读取。
  ```
- **只影响 mobile pi**:这段 override 只在 mobile 服务端建 session 时注入,TUI 直接跑 `pi` CLI 走它自己的 DefaultResourceLoader(无 override),完全不受影响。pi 源码一行未动。

## 四、边界与测试

- 测试用试验路径 + 当前路径(当前会话跑在 4780,不干扰)。
- 上传:文本落盘可被 AI read;图片 ImageContent 进模型;超 4 张拦截。
- 下载:`file:` 链接渲染成按钮;cwd 内可下;`../` 穿越被拒;无 token 被拒;404 文件不存在。
- 历史回看:file: 按钮持久渲染。
