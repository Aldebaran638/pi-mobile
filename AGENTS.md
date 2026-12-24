# project rules here
手机上改过的项目规范

## 平台边界

- 宿主仅在 server/agent/pi.mts 引入编译后的 @local/pi-runtime。禁止加载其他仓库源码、内部路径或源码解析器。
- 容器扩展使用容器内公开扩展 API。任务、Lab、Ideas 和容器编排属于平台。
- 修改后运行 npm run check:architecture 和对应模块测试。使用 node tools/preflight.mjs 隔离验证，保留在线服务。
