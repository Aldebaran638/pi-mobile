# 开发规范（Development Conventions）

> 适用范围：mobile-app 仓库（pi-mobile）及其后端 `server/`。
> 本文档定义**人与 AI agent 共同遵守的工作契约**。它不依赖 pi 的权限系统强制——
> pi 当前无法对 bash 做路径级强制（见 §5），所以这些规则靠**自觉 + 用户监督**执行。
> 状态：生效中。最后更新：2026-12-05。

前端交互另有一份规范：[docs/frontend-rules.md](frontend-rules.md)——状态画在对象上、选择保持、就地编辑、每步有反馈、面板不超两级，每条都附了违反时的典型症状。

---

## 0. 总则

三条主线，按"改动性质"选工具：

| 改动性质 | 用什么 | 例子 |
|---|---|---|
| **改文件内容** | 文件工具（edit/write） | 改 `server/*.mts`、`frontend/src`、文档 |
| **读/探索文件** | 文件工具（read/grep/find/ls） | 看代码、搜引用、列目录 |
| **操作系统/服务** | bash（限白名单，见 §2） | 重启服务、跑测试、git |

核心原则：**能让文件工具做的，绝不用 bash**。bash 只留给"文件和文件系统之外的系统操作"。

---

## 1. 文件修改规范

**规则：所有文件内容改动只用 `edit` / `write` 工具。**

- ✅ 用 `edit`（精确替换）或 `write`（新建/整写）改 `server/`、`frontend/`、`test/`、`themes/`、`docs/`、`android/` 等任何受版本控制的文件。
- ❌ **禁止**用 bash 改文件内容：`sed -i`、`echo ... >`、`cat <<EOF >`、`awk` 重写、`perl -pi` 等一律不用。
- 理由：bash 改文件不可审查、易误伤、绕过 diff；文件工具每次改动都有明确的 old→new 记录。

**例外**：生成**新文件**且内容是脚本一次性产出的（如 `make-icons` 生成的二进制图标），可用脚本跑——但脚本本身要用文件工具写好，且产物应被 `.gitignore` 或明确标注。

---

## 2. bash 使用规范

**规则：bash 仅用于系统操作，且限于以下白名单类别。**

### 2.1 允许的 bash 操作

| 类别 | 例子 | 是否需确认 |
|---|---|---|
| **服务重启** | 仅托管模式下的 `mobile.restart`；不允许从会话里杀宿主 | 需用户点头 |
| **跑测试** | `node test/*.mjs`、`bash run-test.sh`（默认不碰真实模型；`PI_MOBILE_LIVE=1` 才跑 ws-test） | 自由 |
| **语法/构建检查** | `node --check`、`npx tsc`、APK 构建脚本 | 自由 |
| **只读系统查询** | `ss`、`ps`、`curl` 探活、`git` 只读子命令 | 自由 |
| **git（见 §3）** | 子分支上的 commit 等 | 见 §3 |

### 2.2 读取作用域（隐私边界）

- **cwd（工作区）内**：只读随便读，放行。
- **cwd 外**：可能含隐私数据，**不随便读**。确需访问时：
  - 优先用 `read` 工具（pi 对 cwd 外路径会在 ask 模式下弹确认，有原生把关）；
  - 若必须用 bash 读 cwd 外，**先说明理由**，由用户决定。

### 2.3 禁止的 bash 操作

- ❌ 用 bash 改文件（见 §1）。
- ❌ 破坏性命令未确认就执行：`rm -rf`、`git reset --hard`、`git clean`、`kill -9` 非本次启动的进程、`git push --force`。
- ❌ 把 curl/网络命令当"只读"随意放行——curl 能 POST/上传/管道执行，**不进只读白名单**，需要时单独确认。

---

## 3. git 规范

**分支模型（方案 B）：`main` 是集成分支，agent 不直接往 main 提交。**

### 3.1 操作权限

| 操作 | 权限 | 说明 |
|---|---|---|
| `git status/log/diff/branch/show` 等只读 | ✅ 自由 | |
| `git checkout -b <分支>` 建子分支 | ✅ 自由 | 建分支是干活的前提 |
| 在 **feat/ fix/ chore/** 子分支上 `commit` | ✅ 自由 | 分支名要能看出改动性质 |
| `git merge`（合回 main 或分支间） | ⛔ 受限 | **需用户批准**，或由用户执行 |
| `git push` / `rebase` / `tag` / `cherry-pick` | ⛔ 受限 | 需用户批准 |
| `reset --hard` / `clean` / `push --force` / 删分支 | ⛔ 受限 | 破坏性，逐个确认 |

### 3.2 工作流

1. 从 `main` 切子分支：`git checkout -b fix/xxx`（修复）、`feat/xxx`（功能）、`chore/xxx`（杂务/文档）。
2. 在子分支上自由 commit，commit message 写清"改了什么 + 为什么 + 怎么验证的"。
3. **合并回 main 由用户决定**——agent 提请，用户批准或亲自 merge。
4. 切分支前确认服务器状态：4780/4781 跑的是工作区文件，切分支等于间接换代码，避免在分支间横跳时把运行中的服务搞懵。

---

## 4. 文件探索规范（目标态）

**规则：探索代码优先用一等工具 `read` / `grep` / `find` / `ls`，而不是 bash 拼 `grep -rn` / `find` / `ls`。**

- 优势：结构化输出、尊重 `.gitignore`、`limit` 参数、**路径级权限自动生效**（cwd 内放行、cwd 外确认）。
- **现状**：pi 的默认工具集（`createCodingTools`）目前只含 `read/bash/edit/write`，`grep/find/ls` 已实现但未接入默认集。
- **过渡期**：在 pi 接入前，探索仍可用 bash（属 §2.1 只读查询），但**建议优先 `read`**；待 pi 更新后切换到全一等工具。
- 相关建议已提交给 pi 维护者：`docs/pi-tool-permission-proposal.md`。

---

## 5. 权限机制与强制边界（源码核实）

本节说清"**什么能真正被机器强制**"——依据 pi 源码 `8b1203b6a` 的 `core/tool-permissions.ts` 逐条核实，避免误解。

### 5.1 `.pi/tool-permissions.json` 的防篡改设计

源码注释原话：*"Project files can restrict tools directly. Only locally approved rules can grant permission."*（项目文件只能**收紧**工具；**放行**必须来自本地审批。）

- **deny 规则**：可手写、立即生效，且**检查顺序在 allow 之前**（硬底线，连 allow 模式也拦）。已写入三条：`rm -rf /`、`rm -rf /*`、`rm -rf ~`。
- **allow 规则**：**必须带 HMAC 签名**（`approval` 字段，用本机密钥 `~/.pi/agent/tool-permissions.key` 签）。签名只在审批流程里生成——**手写的未签名 allow 规则会被静默丢弃**。这是有意设计，防止项目文件（或有文件写权限的 agent）自我放权。
- **`match` 是精确字符串**（或输入指纹），无前缀/通配符。含 `$()`、引号、重定向的命令无法拆成字面子命令，只能整串匹配。

### 5.2 权限模式：strict / ask / allow

每个会话一个模式（持久化在会话文件，手机端 chip 可切）：

| 模式 | 未匹配时的行为 |
|---|---|
| `strict` | deny |
| `ask`（默认） | 弹审批框：Deny / Allow once / Allow for this session / **Always allow in this project** |
| `allow` | 直接放行 |

**⚠️ 现状：本项目 agent 会话当前是 `allow`（全放行）模式。** 此模式下白名单完全不起作用（根本没有"未匹配→拦截"环节），只有 deny 底线生效。**要让规范在本会话有约束力，需切回 `ask`。**

### 5.3 allow 白名单的唯一合法生成路径

1. 会话处于 `ask` 模式；
2. 命令触发审批框时选 **"Always allow in this project"**；
3. pi 对该**精确命令**签名并写入 `.pi/tool-permissions.json`；
4. 之后**同一精确命令**自动放行；任何变体重新弹框。

→ 白名单**靠使用自然累积**，不是手写出来的。

### 5.4 现在能强制的 vs 待定的

| 规范条款 | 现在能强制？ | 机制 |
|---|---|---|
| 文件工具 cwd 内放行 / cwd 外确认 | ✅ 原生 | `projectFile` 判定，无需规则 |
| deny 底线（危险命令） | ✅ 手写 | 精确字符串，`.pi/tool-permissions.json` |
| allow 白名单 | ⚠️ 仅审批流 | 手写无效（需签名） |
| bash 二进制名白名单（bin） | ❌ 待定 | 见建议书 §2 |
| bash 路径级作用域 | ❌ 待定且存疑 | 见建议书 §3 |

### 5.5 deny 底线的诚实限制

三条 deny 规则只拦上面的**精确字符串**；`rm -rf /home`、`rm -rf $HOME` 拦不住——这是"底线"不是"牢笼"。真正的保护线是 `ask` 模式（一切未白名单的都弹框）。deny 底线的价值：即使在 `allow` 模式下，也硬拦这三条最具毁灭性的命令。

### 5.6 白名单候选清单（ask 模式下遇到时钉住）

- `ss -tlnp`（端口）、`ps -ef`（进程）
- `git status`、`git log --oneline`、`git diff`、`git branch --show-current`（只读 git）
- 不给终止宿主的命令添加白名单。托管重启只通过 `mobile.restart` 发起。


### 5.7 两道本地 pi 扩展闸门（规范的强制执行层）

权限系统只能拦"危险命令"，拦不住"不守流程"。因此本仓库用 pi 的项目级扩展
（`.pi/extensions/*.ts`，pi 自动发现，`/reload` 或新会话生效）补一道自动闸门：

| 闸门 | 钩子 | 时机 | 行为 |
|---|---|---|---|
| `dev-branch-guard.ts` | `tool_call` | `edit` / `write` / `bash` **执行前** | 不在开发分支（`feat/`、`fix/`…）就 block，fail-closed；同时注册 `dev_branch` 工具作为切分支的正当出口 |

`dev-branch-guard` 的语义边界（都是刻意的，别"顺手优化"掉）：

- **bash 一起拦**：只守 `edit`/`write` 挡不住 `echo > f`；拦掉 bash 后，模型切分支走 `dev_branch({action:"create"|"switch"})`，参数逐个校验、不拼 shell 字符串。
- **fail-closed**：git 不可用、非 git 目录、detached HEAD 都按"不在开发分支"处理。
- **每次调用现查分支**（`git branch --show-current`，约 5ms）：一个回合里模型可能自己切过分支。
- **用户自己的 `!command`**（`user_bash`）不经过这里，那是人的输入。
- 它拦的是流程不是安全：扩展与 agent 同权限，别把它当沙箱。

验证：在 `main` 上让 agent 执行 `edit`/`bash` 应被 block，再用 `dev_branch` 切回开发分支应成功。
`.pi/` 被 `.gitignore` 忽略，扩展随仓库入库（`git add -f .pi/extensions/dev-branch-guard.ts`）但其余本地配置不入库。

---

## 6. 规范落地清单

- [x] 本文档建立（`chore/dev-conventions` 分支）
- [x] 自定义答案 bug 修复 + 回归测试（`fix/question-answer-id-collision` 分支）
- [x] 权限机制源码核实；清理 `.pi/tool-permissions.json` 死规则 + 写入 deny 底线
- [ ] **会话切回 `ask` 模式**（当前 allow 全放行，白名单不生效）——用户决定
- [ ] allow 白名单靠审批流累积（自然使用，候选见 §5.6）
- [ ] pi 接入 `grep/find/ls` 到默认工具集（待 pi 维护者，建议书已提）
- [ ] pi 加 `bin` 白名单字段（待 pi 维护者，建议书已提）
- [ ] 规范生效后的首次全流程演练：子分支开发 → 用户合并 → 服务端验证

---

## 附：与既有约定的关系

- 本规范**不修改 pi 源码**，只约定本仓库的工作方式。
- 单端口托管启动见 [supervised.md](supervised.md)。原来独立运行的 4780/4781 不会被自动接管或终止。
- 之前敲定的细节（像素级验证、暗色截图、内联对话框、英文 shell 标签、图标状态指示等 UI 约定）继续有效，不在本文档重复。
## 7. 上线时要做完的数据迁移

改了数据存放位置，光有迁移工具不算完成：**发布后必须真跑一次迁移并核对条数**，否则用户看到的是空数据。

- 灵感池按目录存：新位置 `<cwd>/.pi/ideas/ideas.json`，旧池在 `~/.pi-mobile/ideas/<hash>.json`。
  发布后跑 `node --import ../packages/coding-agent/src/experimental/source-resolver.ts tools/migrate-ideas.mts`，核对 dry run 的 `written` 条数，再 `--apply`。
- 迁移是幂等的（同 id 去重、已完成优先），重复跑安全；旧池只读不删，留作回退依据。
- 核对方式：直接读新池文件数条数，与旧池逐条比对，不要只看工具返回 ok。

## 8. 分层的验证速度（别拿全套回归当日常反馈）

日常改动的反馈必须是秒级；整套回归只在发布前跑一次。按改动范围选层级，不要一律跑全套：

| 层级 | 命令 | 耗时 | 什么时候用 |
|---|---|---|---|
| L0 | `bash test/front.sh` | 约 9 秒 | 改任何前端：类型、架构、320 项组件测试 |
| L1 | `bash test/front.sh --ui task-panel` | 约 30 秒 | 改了界面行为/布局：再跑那一屏的真实浏览器段 |
| L2 | `PI_QUICK=1 bash run-test.sh` | 约 5 分钟 | 改了服务端、协议、任务表、权限等后端路径 |
| L3 | `bash run-test.sh` | 约 8 分钟（浏览器段 3 路并行） | 发布前一次；不绿不发布 |

- 前端改动**不需要**跑后端回归：那 160 多个段和界面代码无关。
- `PI_QUICK=1` 会跳过浏览器段，输出里明确写「是按 0 计入的 SKIP，不是真跑过」；发布前必须再用 L3 跑一次。
- 启动任何回归前先 `bash -n run-test.sh`：我曾在统计行漏一个引号，白跑 15 分钟才在最后炸出来。

### 8.1 按改动选段，别用全量代替判断

155 个后端段每段约 4.6 秒（各自起服务、跑真实会话），所以全量本来就该是十几分钟——并行只省掉了浏览器段那部分。发布前也不该一律全量，按改到的东西选段即可：

| 改了什么 | 跑这些 |
|---|---|
| 只改前端组件/样式 | `bash test/front.sh`（9 秒）；动了界面再 `--ui 那一屏`（+13 秒） |
| 任务表 / 清单 / 催促 / 归档 | `test/checklist-test` `test/plan-tools-test` `test/task-nudge-test` `test/task-stall-test` `test/task-export-test` + `--ui task-panel` |
| 灵感池 | `test/ideas-store-test` `test/ideas-migrate-test` `test/ideas-ws-test` + `--ui`（若有界面改动） |
| Skill | `test/skill-*.mts` 系列 + `--ui skills/session-skills/chip` |
| 计划 / 审阅 / 模型切换 | `test/plan-*.mts` `test/plan-sync-test` `test/plan-model-sync-test` |
| 提问 / 权限 / 协作 | `test/question-*.mts` `test/collab-test` `test/permission-*` |
| 会话恢复 / 压缩 / 回退 / 队列 | `test/multi-state-test` `test/compaction-*` `test/rollback-crash-test` `test/queue-*` |
| `server/server.mts`（单端口路由） | 以上按受影响面尽量齐全，或直接 `PI_QUICK=1` |
| 发布前 | 受影响面 + `test/front.sh`；全量只在改动跨模块或动了 server.mts 时 |

单段跑法：`node --import ../packages/coding-agent/src/experimental/source-resolver.ts test/xxx-test.mts`
