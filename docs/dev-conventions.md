# 开发规范（Development Conventions）

> 适用范围：mobile-app 仓库（pi-mobile）及其后端 `server/`。
> 本文档定义**人与 AI agent 共同遵守的工作契约**。它不依赖 pi 的权限系统强制——
> pi 当前无法对 bash 做路径级强制（见 §5），所以这些规则靠**自觉 + 用户监督**执行。
> 状态：生效中。最后更新：2026-12-05。

---

## 0. 总则

三条主线，按"改动性质"选工具：

| 改动性质 | 用什么 | 例子 |
|---|---|---|
| **改文件内容** | 文件工具（edit/write） | 改 `server/*.mts`、`web/app.js`、文档 |
| **读/探索文件** | 文件工具（read/grep/find/ls） | 看代码、搜引用、列目录 |
| **操作系统/服务** | bash（限白名单，见 §2） | 重启服务、跑测试、git |

核心原则：**能让文件工具做的，绝不用 bash**。bash 只留给"文件和文件系统之外的系统操作"。

---

## 1. 文件修改规范

**规则：所有文件内容改动只用 `edit` / `write` 工具。**

- ✅ 用 `edit`（精确替换）或 `write`（新建/整写）改 `server/`、`web/`、`test/`、`themes/`、`docs/`、`android/` 等任何受版本控制的文件。
- ❌ **禁止**用 bash 改文件内容：`sed -i`、`echo ... >`、`cat <<EOF >`、`awk` 重写、`perl -pi` 等一律不用。
- 理由：bash 改文件不可审查、易误伤、绕过 diff；文件工具每次改动都有明确的 old→new 记录。

**例外**：生成**新文件**且内容是脚本一次性产出的（如 `make-icons` 生成的二进制图标），可用脚本跑——但脚本本身要用文件工具写好，且产物应被 `.gitignore` 或明确标注。

---

## 2. bash 使用规范

**规则：bash 仅用于系统操作，且限于以下白名单类别。**

### 2.1 允许的 bash 操作

| 类别 | 例子 | 是否需确认 |
|---|---|---|
| **服务重启** | `kill` 旧进程 + `nohup bash run.sh`（4780/4781） | 重启 4780（生产）需用户点头 |
| **跑测试** | `node test/*.mjs`、`bash run-test.sh` | 自由 |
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

## 5. 权限现状与诚实限制

**这一节说明"为什么规范靠自觉而非强制"，避免误解。**

- pi 的 `tool-permissions.json` 规则按**命令字符串**匹配，**无法表达"这条 bash 命令只准读 cwd 内的文件"**——路径藏在 shell 语法里，规则层拿不到。
- 所以 §1/§2 的"文件改动走文件工具、读取分 cwd 内外"是**契约**，由 agent 自觉遵守 + 用户在 ask 模式把关，**不是 pi 机制强制**。
- pi 侧能原生强制的：`read/edit/write/grep/find/ls` 这些**文件工具**的 `projectFile` 路径判定（cwd 内放行、cwd 外 ask 确认）——这套已经生效，是 §4 的基础。
- 给 pi 的两条改进建议（降低对自觉的依赖）见 `docs/pi-tool-permission-proposal.md`：
  1. `grep/find/ls` 接入默认工具集 → 探索天然受路径权限管辖；
  2. `PermissionRule` 加 `bin` 字段 → 只读系统命令（ss/ps）可做二进制名白名单。

---

## 6. 规范落地清单

- [x] 本文档建立（`chore/dev-conventions` 分支）
- [x] 自定义答案 bug 修复 + 回归测试（`fix/question-answer-id-collision` 分支）
- [ ] pi 接入 `grep/find/ls` 到默认工具集（待 pi 维护者，建议书已提）
- [ ] pi 加 `bin` 白名单字段（待 pi 维护者，建议书已提）
- [ ] 规范生效后的首次全流程演练：子分支开发 → 用户合并 → 服务端验证

---

## 附：与既有约定的关系

- 本规范**不修改 pi 源码**，只约定本仓库的工作方式。
- 服务器约定不变：4780=生产（无 DEV），4781=开发（`DEV=1`，web 热重载）。
- 之前敲定的细节（像素级验证、暗色截图、内联对话框、英文 shell 标签、图标状态指示等 UI 约定）继续有效，不在本文档重复。