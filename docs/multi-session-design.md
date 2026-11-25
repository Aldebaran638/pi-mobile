# Pi Mobile 多会话并行 — 设计文档

> 核心需求:一个 app 里,多个会话可以**各自并行跑 turn、互不打断**。
> 切走一个正在跑的会话,它**后台继续**;会话列表有**实时"正在跑"状态灯**;切回未完成的会话**实时续上**。
> 同目录并发冲突**不做拦截**(用户自行避免)。

---

## 1. 目标 / 非目标

### 目标
- G1 一个 WS 连接(一个 app)可"查看"多个会话,任意时刻只有一个在被查看。
- G2 查看 A 时,后台的 B 若正在跑 turn,**继续跑、不被 teardown 杀掉**。
- G3 会话列表实时显示每个会话"正在跑 / 空闲 / 中断"状态灯。
- G4 切回一个**还在跑**的会话,实时续上它的输出(不是重头再来)。
- G5 保留现有单会话的全部行为与 112 条断言(单会话是多会话的特例)。

### 非目标(本期不做)
- 两个 app 实例(两标签页/两设备)各开各的会话 —— 架构上天然支持,但 UX 不在本期。
- 同目录并发写冲突的拦截/排队/警告(Q3.A:不拦)。
- 后台会话的实时同屏输出(Q2.B 只要列表状态灯,不要同屏)。
- pi 源码任何改动(只动 `~/workspace/mobile-app/`)。

---

## 2. 核心模型(一句话)

**服务器持有一堆会话对象(Map),每个会话独立跑自己的 turn;WS 连接只"查看"其中一个,切查看对象 ≠ 杀掉被切走的那个。**

```
                    ┌─────────────────────────────────────────┐
                    │              服务器进程                   │
                    │                                         │
  WS 连接 ──查看──▶ │  sessions: Map<sessionFile, Entry>        │
  (一个 app)        │    ├─ A: {session, sm, unsub, streaming} │
     │             │    ├─ B: {session, sm, unsub, streaming} │  ← B 在后台跑 turn
     │ 只收查看中   │    └─ C: {session, sm, unsub, streaming} │  ← C 空闲
     │ 的会话事件   │                                         │
     ◀────────────  │  连接.viewedKey = "A"  (当前查看 A)      │
                    │  切到 B:viewedKey="B",A 仍在 Map 里跑     │
                    └─────────────────────────────────────────┘
```

关键行为变化:**`open` 不再 teardown 上一个会话**。上一个会话留在 Map 里后台跑,只有连接的 `viewedKey` 变了。

---

## 3. 服务器数据模型

### 3.1 全局结构(替换现有的单 `session`/`sm`/`cwd`/`unsubscribe`)

```ts
interface SessionEntry {
  session: AgentSession;                 // pi 会话实例,独立跑 turn
  sm: InstanceType<typeof SessionManager>;
  cwd: string;
  unsubscribe: () => void;               // 该会话的事件订阅(常驻,不随查看切换)
}
const sessions = new Map<string, SessionEntry>();  // key = sessionFile 路径
const clients = new Set<WebSocket>();              // 现有,保留
// 每个连接新增:
(ws as any).viewedKey: string | undefined;         // 该连接当前查看的 sessionFile
```

- **Map 键 = sessionFile 路径**。新会话在 `SessionManager.create(cwd)` 时立刻分配路径(session-manager.ts:989),新旧会话通用,无需临时键。
- **每个会话的 `unsubscribe` 常驻**:后台会话的事件订阅一直在,turn 一直在跑,与"是否被查看"无关。

### 3.2 `state()` 从"全局快照"变成"按会话取"

```ts
async function stateOf(key: string | undefined) {
  const e = key ? sessions.get(key) : undefined;
  if (!e) return { open:false, cwd:undefined, sessionFile:undefined, /* ...全空 */ };
  return { open:true, cwd:e.cwd, sessionFile:e.session.sessionFile,
           streaming:e.session.isStreaming ?? false, compacting:...,
           model:..., thinkingLevel:..., contextUsage:..., drift: await sessionDriftOf(e) };
}
```

`hello` / `state` 推送都用连接自己的 `viewedKey` 取。

---

## 4. 会话生命周期

| 事件 | 行为 |
|---|---|
| **打开(查看)** | `open {cwd, sessionFile?}` → 有 sessionFile 且 Map 已有 → 复用;否则 `createAgentSession` 建入 Map。设 `viewedKey`。**不 teardown 任何旧会话**。 |
| **切换查看** | 发新的 `open` → 只改 `viewedKey`。旧会话留在 Map,turn 继续。 |
| **显式关闭** | `close` → 从 Map 删、`unsubscribe()`、`session.dispose()`、清 `viewedKey`。**只关被查看的那个**。 |
| **后台存活** | 未被查看但**正在跑 turn** 的会话:保留(不等回收,turn 不能断)。 |
| **自动回收** | 未被查看且**空闲**(不 streaming)的会话:延迟回收(如 5 分钟无查看)→ dispose。其历史已全在文件里,重开即恢复,回收安全。 |
| **连接断开** | app 关闭 → 回收所有会话(本期单 app 模型)。 |

> 回收策略保守:**streaming 的会话永不自动回收**,只有"空闲 + 无查看 + 超时"才回收,避免误杀长任务。

---

## 5. 协议改动

### 5.1 WS 消息(语义变化)

| 消息 | 现在(单会话) | 改为(多会话) |
|---|---|---|
| `open {cwd, sessionFile?}` | teardown 旧的 + 开全局 | 建/复用会话入 Map + 设 `viewedKey` + 回 hello。**不 teardown** |
| `close` | teardown 全局 | 只 dispose 被查看的会话 |
| `hello` | 回全局 state+history | 回**被查看会话**的 state+history |
| `prompt`/`abort`/`compact`/`model`/`rename`/`thinking`/`new-session`/`refresh`/`bash_abort` | 操作全局 `session` | 操作 `sessions.get(viewedKey)`(未查看则报错) |
| **新增 `session_status {sessionFile, running}`** | — | 服务器**主动推**:任一会话 streaming 翻转时,发给所有连接(驱动列表状态灯) |

### 5.2 REST 端点去留

| 端点 | 处置 |
|---|---|
| `POST /api/open` | **废弃**(迁 WS `open`)。保留路由但返回 410,或直接删。 |
| `POST /api/close` | **废弃**(迁 WS `close`)。 |
| `GET /api/state` | **废弃**(WS `hello` 取代)。 |
| `GET /api/sessions`、`/api/sessions-all` | 保留(只读列表)。`withStatus` 增补 `running` 字段(从 Map 查该会话是否 streaming)。 |
| `GET /api/browse`、`/api/portproxy`、`/api/models` | 原样保留。 |

---

## 6. 事件路由

- **全量事件**(text_delta / thinking_delta / tool_* / bash_* / agent_* / compaction_* / entry_appended):
  只发给 `viewedKey === 事件所属会话` 的连接。后台会话的事件**不推给连接**(已持久化到文件,切回时重放)。
- **`session_status`**(streaming 翻转):发给**所有**连接(列表状态灯需要,无论当前查看谁)。
- 实现:会话的 `unsubscribe` 回调里,判断"该会话是否正被某连接查看" → 是则发全量事件;同时若 streaming 翻转,广播 `session_status`。

---

## 7. 切回未完成会话的续接(Q4)

切回一个**还在跑**的会话 A 时:
1. 连接 `viewedKey = A`。
2. 服务器先给 A 的**完整历史**(从文件快照,`buildHistory`),客户端清屏重渲染。
3. 紧接着 A 的常驻 `unsubscribe` 把**之后的实时事件**推给连接。
4. 边界处理:**先快照、后接管实时流**。快照包含到"此刻"为止的全部内容;此后事件走实时流,不重不漏(pi 文件写入与事件发射同序)。客户端渲染前清空旧视图,避免重复。

> 效果:切回正在跑的 A,先看到它已输出的全部,然后**实时**看它继续,与一直在看 A 无异。

---

## 8. 客户端改动(app.js)

1. `resumeSession` / `startNewSession`:从 `fetch("/api/open")` 改为 `ws.send({type:"open", cwd, sessionFile})`,等服务器回 hello 再渲染(不再发独立 `hello`)。
2. 切会话 = 发新的 `open`(只改查看对象),**不清空后台会话**(后台是服务器的事,客户端只管自己查看的)。
3. 监听 `session_status` 消息 → 更新会话列表对应行的状态灯(跑=动、闲=静、断=标记)。
4. `state.open`/`state.sessionFile` 语义不变,仍指"当前查看的会话"。
5. 列表行新增"正在跑"灯的渲染(现有 dot/flag 基础上加 running 态)。

---

## 9. 状态灯(Q2.B)

- 服务器:任一会话 `isStreaming` 翻转(在会话的 `unsubscribe` 里检测)→ `broadcast({type:"session_status", sessionFile, running})`。
- 客户端:收到后,若列表里该行可见,立即更新灯;不可见则缓存,下次进列表时按 `/api/sessions` 的 `running` 字段渲染。
- `/api/sessions` 的 `withStatus` 增补 `running: !!sessions.get(s.path)?.session.isStreaming`。

---

## 10. 测试方案

- **保留**:现有 112 条断言(单会话是多会话特例,应全绿)。
- **服务器单元**:Map 里建两个会话,各自 `prompt`,断言**两个 isStreaming 同时为 true**(真并发),事件互不串。
- **WS 集成**:模拟两个连接,连接1 查看 A 跑 turn,连接2 查看 B 跑 turn,断言两连接各自只收自己会话的事件;`session_status` 两边都收到。
- **切换不杀**:连接查看 A(跑 turn)→ 发 open 切到 B → 断言 A 仍 streaming(没被 teardown)。
- **切回续接**:A 跑一半切走,切回 A,断言拿到完整历史 + 实时续上。
- **客户端 jsdom**:切会话后旧会话仍在(服务器侧),列表状态灯随 `session_status` 更新。
- **端口隔离**:照旧 `PI_MOBILE_TEST_PORT`(4781+),不碰 4780。

---

## 11. 风险与回滚

| 风险 | 缓解 |
|---|---|
| 后台会话累积吃内存 | 保守回收策略:streaming 永不回收;空闲+无查看+5min 才回收。 |
| 同目录两会话并发写冲突 | Q3.A 明确不拦,用户自行避免(文档标注)。 |
| 事件路由错乱(串会话) | 严格按 viewedKey 路由 + 集成测试覆盖。 |
| 切回续接漏/重事件 | 先快照后接管实时流 + 客户端清屏重渲染。 |
| 112 条旧断言破 | 单会话行为不变,逐条回归;破了就地修。 |
| 大改引入回归 | 分阶段提交,每阶段跑全套测试;git 可回滚到 develop。 |

**回滚**:`git checkout develop` 即回到单会话版本,服务器/客户端一起回退。

---

## 12. 分阶段实施计划(每阶段可独立验证)

| 阶段 | 内容 | 验证 |
|---|---|---|
| **P1** | 服务器:`session` 单变量 → `sessions` Map;`openSession`/`teardown`/`state`/`buildHistory` 全部按 key 化;**open 不再 teardown 旧会话**。单连接行为不变。 | 现有 112 断言全绿(单会话特例) |
| **P2** | 连接 `viewedKey` 绑定;`prompt`/`abort`/`compact` 等按 viewedKey 取会话;事件按 viewedKey 路由。 | 单连接全绿 + 新增"两会话并发"服务器单元 |
| **P3** | `session_status` 推送 + `/api/sessions` 的 `running` 字段 + 客户端状态灯。 | 状态灯随 turn 起停实时更新 |
| **P4** | 客户端 `open` 从 REST 迁 WS;切回续接(先快照后实时流)。 | 切走不杀 + 切回续接集成测试 |
| **P5** | 回收策略(streaming 永不回收 / 空闲超时回收)+ 连接断开清理。 | 内存不累积;长任务不被误杀 |
| **P6** | 全套回归 + 真机两会话并行验证 + SW bump + 合并。 | 全套断言全绿 + 真机 A 后台跑 B 前台聊 |

> 每阶段独立提交、跑全套测试,绿了再进下一阶段。P1 是地基(单会话行为必须零回归)。

## 13. 实施状态(实际落地)

| 阶段 | 状态 | 说明 |
|------|------|------|
| **P1** | ✅ 完成 | 服务器 `sessions` Map + `viewedKey`;open 不再 teardown。单连接 112 断言零回归。 |
| **P2** | ✅ 完成(简化) | 保留**模块级** `viewedKey`(单 app 足够),新增并发测试证明"切走不打断"。按连接 viewedKey 推迟到多设备需求出现时再做。 |
| **P3** | ✅ 完成 | `running` 集合 + 订阅回调广播 `session_status` + 客户端 `applySessionLamp` 就地改灯。 |
| **P4** | ⏸ 推迟 | 客户端仍走 REST `/api/open`(P1 后已正确:绑 Map 不 teardown)。按连接 WS open 只在多连接场景需要,单 app 无功能缺口。 |
| **P5** | ✅ 完成 | 回收器:streaming/查看中永不回收,闲置>5min 且非查看才回收。`PI_MOBILE_REAP_*` 可覆盖阈值便于测试。 |
| **P6** | ✅ 回归完成 | ws-test + logic-test(117)+ 并发 + 回收 4 套全绿;SW v61 / app.js v54。真机验证待用户确认。 |

> 单 app 场景(Q1.A)的核心需求——切会话不打断后台 turn、状态灯、切回续接、回收——已全部交付。多连接(多设备同时)按连接绑定是后续扩展。
