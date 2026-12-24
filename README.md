# Pi Mobile

面向多容器的 Agent 平台。手机端通过 HTTP 和 WebSocket 接入平台。Pi 负责模型调用、Agent 循环、原始会话历史和工具执行。平台负责把这些能力交给不同工作区、容器和应用使用。

## 从哪里开始读

1. `server/server.mts` 组装 HTTP、WebSocket 和会话服务。`server/apps.mts` 分发应用请求。
2. `server/sessions/` 管会话登记、消息队列、事件和交接。`server/agent/pi.mts` 是宿主加载 Pi SDK 的唯一入口。协作、审批和请求观察也在 `agent/` 中。
3. `server/containers/` 管 Docker 生命周期、容器聊天和终端。`containers/dev/` 放镜像、容器内扩展和网关入口。`server/network/` 管出站规则。
4. `server/tasks/`、`ideas/`、`lab/` 是平台应用。Lab 的容器资源在 `containers/lab/`。新增实验功能可从 `server/lab/lab-start.mts` 开始读。
5. `server/prompts/`、`skills/`、`usage/` 管配置和统计。`terminal/`、`delivery/`、`platform/` 管宿主终端、交付和平台设置。
6. `frontend/src/` 是 React 客户端。发布、回退和守护进程入口留在 `server/` 根目录。

宿主目前在进程内调用 Pi SDK，部分业务代码仍使用 SDK 会话对象。容器已有独立的执行通道。下一步可按发送消息、中止、事件订阅逐项统一两条通道。容器标识、会话标识及工作区应随请求显式传递，避免把单一默认容器当作全局状态。

## 安装和验证

在 WSL Linux x64 中使用 Node 22.22 或同系列更新版本。两个仓库可分别放置。平台不需要 Pi 源码树。

```sh
npm ci
npm --prefix frontend ci
npm run check:architecture
node tools/preflight.mjs
```

预检在临时 HOME 和随机回环端口构建、启动并验证认证。它不会替换在线服务。已有守护服务的机器不要重复执行首次安装流程。开发副本与在线实例不能并发写同一份会话数据。

## 升级引擎

`vendor/` 存放针对当前 Linux 主机打包的离线 SDK，版本及完整性由 package-lock.json 锁定。Pi 维护者在 Pi 仓库执行 `bash scripts/pack-runtime-sdk.sh <输出目录>`。发布新包前递增打包脚本中的 SDK 版本。平台接收新版本 tgz 后执行 `npm install ./vendor/<新包文件名>` 并重新验证。只通过 SDK 公开入口补充能力。

旧版界面和需求说明保留在 [历史文档](docs/archive/README-before-split.md)。其中的目录和启动命令已经过期。
