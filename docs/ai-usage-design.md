# AI 用量口径设计（U529037 产出）

替代旧的 qwenUsage 统计。旧的只统计 qwen-token-plan 前缀、近 7 天、无持久化、无来源区分。

## Mobile 来源凭据

- **实时**：本 worker 打开的会话在 session registry 里，registry 内的会话产生的调用都算 Mobile。
- **历史补录**：会话文件里出现任意 `mobile-*` 自定义条目（mobile-checklist、mobile-permission-request、mobile-update 等）即判定为 Mobile 会话，整条会话的调用都计入。
- **来源不明**：既不在 registry 又没有任何 mobile-* 条目的会话，归入「未归类」，不混入 Mobile 总数。

## 调用标识与去重

- 会话 JSONL 里每条 assistant 消息条目有唯一 `id`，条目在文件里只出现一次（分支不复制条目）。
- 补录与实时记录统一以 `(sessionFile, entryId)` 为键，重复扫描不重复计数。
- 压缩产生的摘要是新条目、真实消耗，照常计入。
- 中断后重发的回合产生新 entryId，各计一次真实调用；没有 usage 的半截条目状态记为「中断」，token 记未知，不记 0。

## 时间归属

- 用 `message.timestamp`（epoch 毫秒，响应时刻）。
- 按本机显示时区分日。
- 无时间戳的旧条目归「未知时间」，单列。

## Token 口径

pi 已把各服务商归一成 `Usage { input, output, cacheRead, cacheWrite, cacheWrite1h?, reasoning?, imageOutput? }`：

- `total = input + output + cacheRead + cacheWrite`（cacheWrite1h 是 cacheWrite 的子集，不相加）。
- `reasoning`、`imageOutput` 是 output 的子集，只做展示拆分，不相加。
- 各服务商的差异（Anthropic input 不含缓存、Qwen input 含全量等）由 pi 归一层处理，统计层不再换算。
- assistant 消息没有 usage 字段（中断、失败或服务商不报）：请求数照计，token 状态「未知」，汇总时未知单列。

## 记录内容

每次调用存一条元数据：时间、sessionFile、entryId、provider、model、用途（chat/plan/execute/compact）、状态（完成/失败/中断）、Usage 字段。不存正文、灵感、密钥。
