# π Mobile 前端协议盘点（Phase 0）

本文记录当前工作树的实际 wire 格式，不是新 API 提案。来源：`server/server.mts` 的 `stateOf`、`buildHistory`、`helloPayload`、HTTP/WS handlers；`server/{ui-bridge,collaboration,theme-pack}.mts`；`web/index.html`、`web/app.js` 的 API、导航、事件及桥接入口；Android 的 `FrontendShell`、`SessionSocket`、`CompletionService`、`MainActivity`；pi SDK 的 `AgentSessionEvent`、`AgentEvent`、`AssistantMessageEvent`。`?` 表示字段可省略（JSON 不序列化 `undefined`），与 `null` 不同。

## HTTP

`/api/*` 先验 `?token=` 或 `Authorization: Bearer …`（若 URL 提供了值则优先用它）；不通过为 `401 {error}`。JSON 响应 `no-store`；未匹配的方法或路由返回 `404 {error}`；未捕获错误返回 `500 {error}`。后端测试可用 `PI_MOBILE_NO_AUTH=1`；不用真实令牌写进构建产物或测试夹具。

| 方法、路径 | 输入 | 成功响应与特殊分支 |
| --- | --- | --- |
| `GET /api/state` | 无 | 扁平 `SessionState` 加 `token`（免鉴权时为 `null`）。全局 viewed 快照，不是当前标签页的权威状态。 |
| `GET /api/browse` | `path?`，默认 home，支持 `~` | `{path,parent: string\|null,dirs:string[],files:string[]}`；非目录 `400`。`/mnt/c` 没有前端/服务端专用路由。 |
| `GET /api/sessions` | `cwd` 必填 | `{sessions:SessionRow[]}`；缺 `cwd` 为 `400`。 |
| `GET /api/sessions-all` | 无 | `{sessions:SessionRow[]}`。 |
| `POST /api/open` | JSON `{cwd,sessionFile?}` | `{ok:true,...SessionState}`；缺 `cwd` 为 `400`。没有 `forceNew` 参数；不带 file 时可能复用同目录会话；**不绑定 WS**。 |
| `POST /api/close` | 无 | `{ok:true}`；关闭全局当前会话并广播 `closed`（无会话可关则不广播）。 |
| `GET /api/models` | 无 | `{models:[{provider,id,name,reasoning}]}`；WS 目录另有 `thinkingLevelMap?`。 |
| `GET /api/history` | `sessionFile`（必须仍打开）；`before?` 或 `item?`（优先） | `{history,historyPage}` 或 `{item}`；未打开 `404`，游标/条目失效 `409`。支持 gzip，按 accept-encoding 协商。 |
| `GET /api/file` | `path`（相对当前 cwd 或绝对） | 文件字节 + `Content-Disposition: attachment`；缺路径/当前 cwd `400`，越界 `403`，不存在/非文件 `404`（错误为纯文本）。服务端以共享 cwd 解析，没有会话参数；也供图片内联使用。 |
| `GET /api/apk` | 无 | Android 构建 APK 下载或纯文本 `404`。不是 `GET /pimobile.apk` 所提供的 `web/pimobile.apk`，两者当前不保证同版本。 |
| `GET /api/portproxy` | 无 | `{wslIp:string\|null,rules:[{listenAddress,listenPort,connectAddress,connectPort,status}],firewallRule:boolean,firewallLan:boolean}`；`status` 为 `ok/stale/windows/external`。仅查询；无 `netsh.exe` 时可能为空。 |
| `POST /api/theme-pack` | JSON `{mode:"new"}` 或 `{mode:"edit",theme:{id,name,…}}` | `{name,ticket}`；错误 `400`，包请求 ≤256 KiB；编辑快照是数据（含函数源码文本），服务端不执行。 |
| `GET /api/theme-pack` | `ticket` | ZIP 下载；五分钟有效，当前实现允许有效期内重复下载；无效/过期 `404`。 |
| `GET /api/android-shell` | 无 | `{files:Record<string,string>}`，路径以 `/` 开头、值为 Base64；详见 Android 节。 |
| `GET /api/completions` | 无 | NDJSON 长连。首行 `{connectedAt}`，之后 `{sessionFile,title,at}`，10 秒空行心跳；仅非中止 `agent_settled` 且会话原处于运行中时发通知；不补发历史。 |

- `SessionState = {open,cwd?,sessionFile?,sessionName?,sessionTitle,streaming,compacting,model: {provider,id,name}|null,thinkingLevel?,permissionMode,contextUsage,drift}`；`permissionMode` 为 `strict/ask/allow`；`contextUsage` 为 `{tokens:number|null,contextWindow:number,percent:number|null}` 或 `null`。
- `SessionRow = {path,id,cwd,name?,parentSessionPath?,created,modified,messageCount,firstMessage,allMessagesText,open,running,interrupted}`。日期为 JSON 字符串；旧会话的 cwd 可以为空。`interrupted` 从文件尾推断，与实时 `running` 不同。
- 无鉴权静态 `GET /` 映射 `web/index.html`，其余映射 `WEB_DIR=web/`，没有通配路由回退；`GET /themes/*` 单独从仓库根 `themes/` 读取。HTML/JS/CSS 和主题 `no-cache`，其余最长 300 秒。DEV 只监听 `WEB_DIR`，以 `__dev_reload` 广播；Vite 开发热更新与此独立。

## WS：升级和上行

浏览器用 `/ws?history=paged&token=…`（按 HTTP/HTTPS 选 WS/WSS）；未认证关闭码 `4401`。服务端 JSON 文本消息，连接成功主动发 `hello`；协商 permessage-deflate。ping/pong 是协议帧（服务端 30 秒检查一次），不是应用消息。浏览器内核处理 pong；Android native 以请求头 `X-Pi-Mobile-Transport: android-service` 取 300s 容忍窗口（普通连接 60s）。

| `type` | 字段与语义 |
| --- | --- |
| `hello` | `historyVersion?:{count,tailId,format?}`；请求当前快照；不是绑定动作。 |
| `open` | `cwd,sessionFile?`；打开/复用，设置连接的 `viewedKey`，回 `hello`。 |
| `new-session` / `close` / `refresh` | 无额外字段。`new-session` 按当前目录强制新建并绑定，发 state（**不发**对应 hello）；`close` 销毁当前会话；`refresh` 从磁盘重开并回 hello，可能先发 closed，对流式会话拒绝。 |
| `prompt` | `text?`, `files?:[{name,data,mime?,isImage?}]`, `bang?:0\|1\|2`, `queue?:"steer"\|"followUp"`。`data` 是纯 Base64。也兼容文本首部 `!`/`!!`；`/reload` 原地重载，不进入模型。上传落 `<cwd>/uploads`；非图在用户内容内追加上传附注，图送视觉模型。流式期间 queue 生效，非 `followUp` 默认为 steer。 |
| `abort` / `bash_abort` / `compact` | 无额外字段。`abort` 中止生成并取消压缩；`bash_abort` 单独中止指令。 |
| `model-catalog` / `model` | 无字段刷新可用模型；`model` 传 `provider,id`，以 state 确认选中；找不到时发 models 加 error。 |
| `rename` / `thinking` | `name`（单行、trim、空名不提交）/ `level`（pi 考虑档位，不能假设所有模型支持每档）。 |
| `ui-select-answer` / `ui-confirm-answer` / `ui-input-answer` / `ui-editor-answer` | `id,value?`，依次为选项**字符串**、布尔、文本、文本；取消可不带值。 |
| `ui-question-answer` | `id,answer`；`answer:{status,answer?,option?,options?,customAnswer?,draft?}`。`status` 为 `answered/deferred/cancelled/skipped`；索引为零基，draft 为 `{selectedOptions:number[],customAnswer:string,text:string}`。`id` 用 wire dialog id，**不是** `questionId`。 |
| `terminals`（旧名 `shell-tasks`） | 无额外字段，请求列表。 |
| `terminal-start`（`shell-start`） / `terminal-view`（`shell-view`） | `name,description,command` / `id`；查看旧接口取整段最近输出。 |
| `terminal-close`（`shell-stop`） / `terminal-interrupt` | `id`。 |
| `terminal-subscribe` / `terminal-unsubscribe` | `id`；首帧 `reset:true`，之后约 200ms 轮询 preview 发送差量，不推进 pi 的 read 游标。连接关闭自动清理；切详情/退出弹层也须退订。 |
| `terminal-input` / `terminal-signal` | `id,data`（原始输入字符串，换行需自己带）/ `id,signal?`（只接受 `SIGINT`，默认 `SIGINT`）。旧 UI 还送 `source,clientId`，当前 server 不读也不回显。 |
| `plan-mode` / `plan-review` / `permission-mode` | 前二者无字段，分别切换及打开计划审阅；后者 `mode:"strict"\|"ask"\|"allow"`。 |

## WS：下行

| `type` | 字段（不含 `type`）与作用域 |
| --- | --- |
| `hello` | `dev,state,history,historyVersion,models,historyPage?,liveTail?`。初连或 open/refresh/hello 后均可能收到；不含请求 ID。 |
| `state` / `models` | 扁平 `SessionState` / `{models}`（模型 `{provider,id,name,reasoning,thinkingLevelMap?}`）。state 可广播，也可只发给查看者。 |
| `event` / `session_status` | `{sessionFile?,event}` / `{sessionFile,running}`。会话事件全量广播，由客户过滤；特殊模型回退 `event` 无文件标签。`session_status` 为全局列表信号。 |
| `closed` / `error` / `__dev_reload` / `reload_done` | 无字段 / `message` / `file` / 无字段。`error` 可为直返或广播。`closed` 和 `reload_done` 不带会话标签。 |
| `user_prompt` | `text,queued?`（`steer/followUp`）；不带会话标签。排队消息应由 `queue_update` 表示，等 `message_start` 投递后才落用户卡片。 |
| `bash_start` / `bash_chunk` / `bash_result` | `{command,excluded}` / `{chunk}` / `{output,exitCode?,cancelled,truncated}`；全局广播，**没有 `sessionFile` 或命令 ID**。定稿输出以 `bash_result.output` 为准。 |
| `ui-select` / `ui-confirm` | `{sessionFile,id,title,options:string[]}` / `{sessionFile,id,title,message}`。 |
| `ui-input` / `ui-editor` | `{sessionFile,id,title,placeholder?}` / `{sessionFile,id,title,prefill?}`。 |
| `ui-question` | `{sessionFile,id,questionId,question,options?:{label,description?}[],multiSelect,canDefer,draft?}`。 |
| `ui-notify` / `ui-status` | `{sessionFile,message,tone:"info"\|"warning"\|"error"}` / `{sessionFile,key,text?}`（无 text 清除）。桥接消息面向查看者。 |
| `terminals` | `{sessionFile,terminals:[{id,name,description,cwd,state,commandState?,command?,exitCode?,signal?,startedAt}]}`。state 为 `open/closing/exited`，commandState 为 `running/finished`。旧客户端兼容 `shell-tasks`/`tasks`，现在服务端不发旧名。 |
| `terminal-output` / `terminal-data` | `{sessionFile,ok,name?,command?,state?,commandState?,exitCode?,output?}` / `{sessionFile?,id,text,reset,state?,commandState?,exitCode?,command?}`；前者是整段，后者是流。旧客户端还接受 `shell-output` 与增量的 `kind/clientId`，当前后端不发送这些扩展。 |
| `terminal-result` / `terminal-start-result` | `{ok,error?}` / `{ok,id?,error?}`；旧客户端兼容 `shell-result`。输入/信号正常时无 ACK。 |
| `plan-state` / `permission-mode` | `{sessionFile,active,planMarkdown?}` / `{sessionFile,mode}`；计划条目写入及 settle 都可能广播计划状态。 |

`event` 里转发的是 SDK 对象，而不是 `HistoryItem`：

| SDK `event.type` | 载荷 |
| --- | --- |
| `agent_start`, `turn_start` | 无。 |
| `agent_end`, `agent_settled`, `turn_end` | `{messages,willRetry}` / `{aborted}` / `{message,toolResults}`。`agent_end` 不是收工；回合结构以 `agent_settled` 结束。 |
| `message_start`, `message_end` | `{message}`。`message.role` 区分 `user/assistant/toolResult/bashExecution/custom` 等 SDK 或扩展消息；时间戳通常是毫秒（历史条目用 ISO）。 |
| `message_update` | `{message,assistantMessageEvent}`。SDK 子事件：`start(partial)`；`text/thinking_start(contentIndex,partial)`，`*_delta(contentIndex,delta,partial)`，`*_end(contentIndex,content,partial)`；`toolcall_start(contentIndex,partial)`、`toolcall_delta(contentIndex,delta,partial)`、`toolcall_end(contentIndex,toolCall,partial)`；`done(reason,message)` / `error(reason,error)`。存储未知事件的策略应为可忽略、不让已知事件解析失效。 |
| `tool_execution_start/update/end` | 三者皆有 `toolCallId,toolName,parentToolCallId?`；start/update 有 `args`，update 有 `partialResult`，end 有 `result,isError,durationMs?`。任意工具详情以 `unknown`/JSON 结构收窄。 |
| `queue_update` | `{steering:string[],followUp:string[]}`。 |
| `compaction_start` / `compaction_end` | `{reason}` / `{reason,result?,aborted,willRetry,errorMessage?}`，reason 为 `manual/threshold/overflow`；卡片使用 `result.summary/tokensBefore`。 |
| `entry_appended` | `{entry}`；需识别已知分支的 `custom_message`、`compaction`、`branch_summary`、`label`、`model_change`、`thinking_level_change`。外层还会发送单独的计划状态。 |
| `session_info_changed` / `thinking_level_changed` | `{name?}` / `{level}`。 |
| `auto_retry_start` / `auto_retry_end` | `{attempt,maxAttempts,delayMs,errorMessage}` / `{success,attempt,finalError?}`。 |
| `summarization_retry_scheduled` / `summarization_retry_attempt_start` / `summarization_retry_finished` | `{attempt,maxAttempts,delayMs,errorMessage}` / `{source:"branchSummary"}` 或 `{source:"compaction",reason}` / 无。 |
| `bash_execution_update` | `{id?,delta}`（SDK 事件；指令卡当前用独立的 `bash_*`）。 |
| `custom_message` | 不是常规 SDK event；server 另发的模型回退 `{customType:"mobile",content,display:true,id:"fallback",parentId:null,timestamp}`。 |

## 历史与流式归一化输入

- 版本 `{count,tailId:string|null,format?:"paged-v1"}`：`history:null` 是命中缓存而非空历史。缓存须按会话和版本共同校验，未命中时重取；`history:[]` 是真空数组。`historyPage:{sessionFile?,before:string|null,total}`；`before` 是排他性条目 ID，返回旧→新。每页最多 40 条，目标 192 KiB；大于 24 KiB 的单项用 deferred，但部分预览字段仍可很大，所以不能视作硬字节上限。
- `liveTail?:{kind:"assistant",parts,streaming:true}` 只含当前末条助手的 text/thinking，**无 timestamp、ID 或原始 contentIndex**，并且不包括工具、队列、bash 或待答对话框。历史 `kind:"deferred"` 是大条目的惰性占位，不是 SDK 的 `stopReason:"deferred"`。
- 历史记录通用字段 `historyId`（日志条目 ID）、`timestamp`（ISO）；同一工具以 `toolCallId` 连接调用与结果，别以时间戳当唯一键。

| `kind` | 通用字段以外的载荷 |
| --- | --- |
| `user` | `text,images?:{data,mimeType}[]`。 |
| `assistant` | `parts,model,provider,usage,stopReason,errorMessage?`。parts 是原顺序 `{type:"text"\|"thinking",text}` 或 `{type:"toolCall",toolCallId,toolName,args}`。旧/不完整条目可能缺 usage 等字段。 |
| `toolResult` | `toolCallId,toolName,text,isError,details?`。 |
| `bash` | `command,output,exitCode?,cancelled,excluded?,truncated?`。 |
| `custom` | `customType,text`；只包含可显示记录。含计划与协作类扩展消息。 |
| `compaction` / `branch` | `summary,tokensBefore` / `summary`。 |
| `system` | `tone,text,label?`；来源含 `model_change`、`thinking_level_change`、`label` 以及老摘要角色。 |
| `deferred` | `itemKind,bytes,toolName?` + 按原 kind 的预览：assistant 的 `model/provider/parts`（前两块）、toolResult 的 `toolName/text`（前 200 字）、bash 的 `command/exitCode`、compaction 的 `summary/tokensBefore`、branch 的 `summary`、user 的 `text`、system 的 `tone/text`、custom 的 `customType/text`（前 200 字）。用 `/api/history?sessionFile=…&item=…` 替换。 |

## Android 桥接与静态托管

- APK 用本机 relay origin，`PiSessionSocket.open(id, Number(location.port))` **传本地端口**（Java 转为远端端口）；`send(id,json)`、`close(id)` 与浏览器 transport 同义。Java 自带原生认证与断线重建（4401 除外），JS 不应再开一套自动重连定时器。
- 注册 `window.__piSocketEvent(id,type,data)` 后才 `open`。`open` 数据为空，`close` 数据是十进制关闭码字符串；`message` 可直接携带 JSON；`message-file` 数据是 key，循环 `PiSessionSocket.readChunk(id,key)` 至空字符串，再按顺序拼为一条 JSON（每块最多 32768 UTF-16 单元，可能跨代理对）。**同步返回 `true` 才 ACK**；不 ACK 则 native 约 250ms 后重投。老 socket id 应确认并忽略，避免堵队列。
- `window.PiMobileAndroid?.viewing(sessionFile)` 在聊天页可见时回报当前文件，其余回报 `""`，用于原生通知抑制。APK 当前从 URL 注入 token；只删除 URL 的 token 参数，不改 `location.port` 或其他路由状态；浏览器用 `pi-mobile-token` 延续认证。旧页面目前存 token 但没有清理 URL；新页面后续需补。
- `FrontendShell` 依赖 `/` 或 `/index.html` 导航和 `/api/android-shell` 的原子快照：后端收集 `web/` 和 `/themes/`（`html/js/css/webmanifest/png/svg/webp/ico/woff2`），原始总量限 4 MiB，native 对 Base64 JSON 限 6 MiB，且**必须含非空 `/index.html`、`/app.js`、`/styles.css`**。快照按路径拦截，忽略 query；不拦 `/api/`、`/ws`。旧 APK 遇快照 404 会回退在线页面，否则用最近的离线快照。
- Phase 6 必须让切换后的真实构建仍提供上述三项及全部依赖（可将 Vite 主入口和主 CSS 产物定为这两个名字，其余模块正常打包并进入快照），验证 APK 下载与离线启动，而非仅更改 `WEB_DIR`。Vite 的开发客户端不能进 APK 快照。现有 `web/pimobile.apk` 仅作为公开静态资源复制，快照不收 `.apk`。WebView 不注册浏览器 SW，升级后应继续清理它的旧注册。
- `/api/theme-pack` 还直接读取 `web/app.js`、`web/styles.css`、`web/index.html` 的聊天结构和 `web/icons/providers`；归档旧目录前必须迁移制作包参考源和校验脚本，不能用压缩 bundle 替代作者参考。
- 主题保持 `PiThemeEngine` 的 `register/unregister/use/list/getActive/validate/getSchema/syncMode`、`PI_THEME` 和预装队列兼容，保留 DOM/CSS 主题钩子（含 `#sticky-head`、过程块、π 状态、思考/工具等）。`tno-neural-1962.js` 顶层先 `validate` 再 `register`，必须在引擎就绪后运行；Phase 0 不执行插件。首帧昼夜模式使用 `pi-theme` 或系统偏好，插件选择与隐藏另用 `pi-theme-plugin` / `pi-theme-hidden`。脚本主题只信任审查过的来源。

## 后续阶段的实测重点

1. **绑定和乱序**：初始 hello 可能对应别的连接的全局会话，不能先提交它再用旧值覆盖 URL。URL > `pi-mobile-last-session` > 首个服务端快照；目标会话由 HTTP open 解析后仍须发 WS open。快照无请求 ID，切换/重连要做目标校验和代际隔离；`new-session` 要用受控的 state/后续 hello 流程，不假定会自行回 hello。
2. **缺少作用域的帧**：普通 SDK 事件有文件标签；`bash_*`、`closed`、`user_prompt`、部分错误没有，不能伪装成文件级可严格过滤。需要保守地只接进本地已知操作，后台 bang/closed 归属若要真正保证，必须另做向后兼容的服务端补强（不是 Phase 0）。终端轮询与 `/api/file` 仍读取共享别名；`dlg-N` 计数在各会话独立，但答案按 id 跨会话遍历。切换、复用和并发回归应把这些列为契约边界，不在前端臆造字段。
3. **实时和回放一致**：`message_end` 调整最终内容并按工具 ID 去重；重试事件不落盘，需从 assistant error/aborted 回放重建；压缩/分支是会话级条目，避免实时 `compaction_end` 与 `entry_appended` 重复。`queue_update` 与用户实际投递分离，工具至少一轮动画是纯展示态。
4. **回归基线**：`test/logic-test.mjs` 还依赖旧 DOM/CSS 钩子、真实模型和 Windows PortProxy，不能直接改名算新前端测试。保留旧套件；从其会话恢复、分页、压缩、rename、权限、bang、状态灯等场景提取可靠夹具，再用 Vitest 与隔离的真实浏览器/后端验证。

## React 切换时落地的向后兼容扩展

以上盘点描述 Phase 0 基线。现在新增的字段都是可选兼容项：

- `open/new-session/refresh/close`：新客户端可提交 `requestId`，对应的定向 `hello/closed/error` 回显该值；`new-session` 可传 `cwd`，有 `requestId` 才额外发绑定后的 `hello`。旧客户端不需提交这些字段。`hello.state` 新增 `planActive?/planMarkdown?`，`hello.liveTail.parts` 在可用时附原始 `contentIndex`，并可带当前工具块；已持久化的最后一条助手消息不再作为在途消息重发。历史助手项增加 `messageTimestamp` 让思考折叠状态能跨实时、历史保留。
- `closed`、`bash_*` 现在也可附 `sessionFile`。新客户端按会话过滤；旧客户端继续照常接收。新客户端的 `ui-*-answer` 可带 `sessionFile`，有值时不跨会话搜索同名 `dlg-N`。终端订阅在创建时绑定会话，不再随共享 viewed 别名变化；截断时发 `reset:true`，旧增量语义不变。
- `/api/state`、`/api/file` 可带 `sessionFile`；无值继续按旧共享会话语义。下载另外校验符号链接解析后的实际路径也不逃出 cwd。
- 静态目录受 `PI_MOBILE_WEB` 控制；`/themes/`、`/api/android-shell` 和主题包路径不变。部署说明见 [README](./README.md)。

- 发布整理时移除了静态目录中内嵌有效令牌的 APK 副本；`/pimobile.apk` 现是受鉴权的 `/api/apk` 别名。Android 的本地构建从 `PI_MOBILE_TOKEN` 或 `~/.pi-mobile/token` 生成 Java 配置，不应上传构建产物。
