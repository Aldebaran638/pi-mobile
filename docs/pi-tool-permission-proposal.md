# pi 工具与权限系统改进建议书

> 起草：mobile-app 侧 agent（与用户共同讨论产出）
> 日期：2026-12-05
> 对象：pi（earendil-works/pi）核心维护者
> 相关代码：`packages/coding-agent/src/core/tools/index.ts`、`packages/coding-agent/src/core/tool-permissions.ts`、`packages/coding-agent/src/core/sdk.ts`

## 背景与动机

mobile-app 项目的开发者正在建立 AI 协作开发规范：

1. 文件修改只走文件工具（read/edit/write），不走 bash sed/重定向
2. 文件探索尽量不依赖 bash；bash 收缩到"服务重启 + 验证"场景
3. 隐私边界：cwd（工作区）内自由读，cwd 外可能含隐私数据，需限制
4. git：开发子分支上 commit 自由，merge 等操作受限（规范层，不在 pi 管辖内）

现状矛盾：**bash 是文件探索的唯一通道**——全放开则隐私边界失守，全禁止则 agent 效率暴跌（纯 read 工具探索代码太慢）。

本文提出两个小改动 + 一个方向性建议，让上述规范可以用**现有权限机制原封不动**落地。

---

## 建议一（高优先级）：把 grep/find/ls 加进默认工具集

### 现状

`createCodingTools`（交互模式默认装配）只含 4 个工具：

```ts
// tools/index.ts:195
export function createCodingTools(cwd: string, options?: ToolsOptions): Tool[] {
	return [
		createReadTool(cwd, options?.read),
		createBashTool(cwd, options?.bash),
		createEditTool(cwd, options?.edit),
		createWriteTool(cwd, options?.write),
	];
}
```

但 `createGrepTool` / `createFindTool` / `createLsTool` **已经存在且质量很高**：

- grep 基于 ripgrep，尊重 `.gitignore`，结构化参数（`pattern`/`path`/`glob`/`limit`/`contextLines`/`ignoreCase`/`literal`）
- 近期仍有 PR 修复（#12116 anchor 问题、#11895 glob 相对路径），处于打磨期
- SDK 已导出（`sdk.ts` 的 `createGrepTool` 等），`createAllTools` 与 `createReadOnlyTools` 均已收录
- **权限层已经认识它们**：`tool-permissions.ts` 的 `FILE_TOOLS = {read, write, edit, find, grep, ls}`，`projectFile` 判定（cwd 内自动放行、cwd 外走模式决策）对它们生效
- `collaboration-controls.ts` 的 `READ_TOOLS = {read, find, grep, ls}` 也已就位

唯一缺的就是**默认装配这一步**。

### 改动建议

组合式装配（消除与 `createReadOnlyTools` 的重复罗列）：

```ts
export function createCodingTools(cwd: string, options?: ToolsOptions): Tool[] {
	return [
		...createReadOnlyTools(cwd, options),   // read + grep + find + ls
		createBashTool(cwd, options?.bash),
		createEditTool(cwd, options?.edit),
		createWriteTool(cwd, options?.write),
	];
}
```

顺序考虑：只读探索在前、bash 居中、变更在后——对模型的工具选择有正向引导（先探索、后动手）。

### 配套建议

1. **留退出阀门**：settings 加开关（如 `tools.grep: false`），默认开。`ToolsOptions` 本就按工具传参，成本低。
2. **不要加 powershell**：Windows 场景 bash 走 WSL interop 已覆盖，`createAllTools` 保留即可。
3. **测试**：
   - 断言 `createCodingTools` 工具名集合 = `{read, grep, find, ls, bash, edit, write}`（防回归）
   - 权限用例：grep/find/ls 对 cwd 外路径在 ask 模式下触发确认（验证 `projectFile` 判定生效）

### 预期收益

- agent 文件探索不再依赖 bash，结构化输出 + limit 参数比手拼 `grep -rn` 快且准
- 路径级隐私边界**自动生效**（现有 `projectFile` 机制，零新代码）
- 经由 SDK `createAgentSession` 的下游项目（如 mobile-app 的移动端会话）**自动受益**，无需下游改动

---

## 建议二（中优先级）：PermissionRule 增加 `bin` 字段（二进制名白名单）

### 现状与缺口

bash 权限目前只能匹配**命令字符串**：

```ts
// tool-permissions.ts
const matches = (rule, value) =>
	rule.match === undefined || rule.match === value || rule.match === fingerprint;  // 全串相等
```

- `literalCommands` 按 `&& || | ; \n` 拆分子命令，任何一段含引号/`$()`/特殊字符即放弃拆分（返回 `undefined`）——保守但正确
- 白名单分支要求 `commands?.every(...)` 每段都命中——链式安全，已做对
- 解析失败落到模式决策（ask）——兜底正确
- 已有硬编码先例：`command === "pwd" || command === "git status --short"` 永远放行

**缺口**：无法表达"某二进制名的任意调用"。精确匹配下 `ss -tlnp`、`ss -tln`、`ss | grep x` 各需单独钉一条规则，变体无穷，枚举爆炸。

### 改动建议

```ts
export interface PermissionRule {
	workspace?: string;
	sessionId?: string;
	tool: string;
	decision: "allow" | "deny";
	match?: string;
	bin?: string;   // 新增:二进制名白名单,如 "ss"、"ps"、"uptime"
}
```

匹配逻辑升级：

1. 对每个字面子命令做 **token 化**：取首个空格前的二进制名
2. `rule.bin === 二进制名` → 该段放行（与现有 `match` 精确命中取或）
3. `every()` 链检查、解析失败 → ask 兜底：**一行不动**
4. 把 `pwd` / `git status --short` 硬编码收编进 `bin` 机制，代码更干净

### 两个必须注意的点

1. **必须 token 化，禁止 `startsWith`**：`ss` 与 `ssh` 都含 "ss"，前缀子串匹配会误放 `ssh`。取"第一个空白前的完整 token"才是二进制名。
2. **明确不支持 curl 类命令**：curl 是通用网络客户端，`-X POST`/`-T` 上传/`| sh` 都是危险形态，且形态无穷，`bin` 白名单表达不了参数约束。curl 应留在 ask 模式人工确认。**不要**为 curl 做"带禁用参数清单"的放行——复杂度与风险不成比例。

### 预期收益

- 用户可用一条规则放行整个只读命令族：`{tool:"bash", decision:"allow", bin:"ss"}`
- 固定配方（如重启命令串）仍可用现有精确匹配/fingerprint 钉住，两种机制互补

---

## 方向性建议（暂不实现）：bash 路径级权限的定位

讨论过的"bash 读 cwd 外需确认"需求，最终结论是**不在规则层硬做**：

1. 静态分析任意 shell 命令找路径本质不可靠（变量/子 shell/相对路径/符号链接）
2. 建议一落地后，文件探索走 grep/find/ls，`projectFile` 机制已覆盖路径边界
3. bash 剩余职责（系统状态查询、重启、验证）本来就不涉及"读工作区文件"
4. 需要严格边界时，`containerization.md` 的进程级隔离是既有正解

若未来仍想做，唯一可接受的形态是**启发式路径 token 扫描 + 不可分类一律 ask**（漏网不是漏洞，只是多一次确认）。但建议一 + 二落地后，预计收益很小，优先级最低。

---

## 规范落地映射表

| 开发者规范 | 实现方式 | 状态 |
|---|---|---|
| cwd 内自由读 | FILE_TOOLS `projectFile` 自动放行 | ✅ 已有 |
| cwd 外读弹确认 | 同机制 + ask 模式 | ✅ 已有 |
| 文件探索不依赖 bash | 建议一（grep/find/ls 进默认工具集） | ⏳ 待实现，~10 行 |
| bash 收缩到重启/验证 | 建议二（bin 白名单）+ 精确匹配钉固定配方 | ⏳ 部分已有 |
| git 子分支 commit 自由 | 用户侧工作流规范 | 规范层，非 pi 职责 |

## 优先级与成本总结

| 建议 | 代码量 | 收益 | 建议时机 |
|---|---|---|---|
| 一：grep/find/ls 进默认集 | ~10 行 + 测试 | 高（直接解决探索效率与隐私边界） | 立即 |
| 二：`bin` 字段 | ~15 行 + 测试 | 中（bash 白名单省心） | 可延后 |
| 三：bash 路径扫描 | 大（启发式） | 低（前两者已覆盖场景） | 暂不做 |

## 验证方式

建议一合并后，mobile-app 侧将：

1. 在移动端会话（走 SDK `createAgentSession`）实测 grep/find/ls 可用性
2. 验证 cwd 外路径触发权限确认弹窗
3. 按新规范跑一轮"服务重启 + 验证"流程，确认 bash 仅剩白名单操作

---

*附：本建议书基于 pi 源码 `8b1203b6a`（2026-12-05 时点）分析撰写，行号引用以该版本为准。*