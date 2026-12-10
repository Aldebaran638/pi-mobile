# π Mobile · React 前端

独立 Vite + React + TypeScript 工程，旧 `web/` 留作回滚和主题制作包的参考源。后端契约及兼容扩展见 [PROTOCOL_AUDIT.md](./PROTOCOL_AUDIT.md)。

```bash
npm ci --prefix frontend
npm run dev:frontend          # 127.0.0.1:5173 → 127.0.0.1:4780
npm run build:frontend        # 生成 frontend/dist，不修改 web/
npm run check:frontend:react
(cd frontend && npm run typecheck && npm run lint && npm test)
npm run check:frontend       # 旧前端、制作包参考源码门禁
```

使用 Node 22.22.2+（22.x）、24.15.0+（24.x）或 ≥26。开发代理 `/api/`、`/ws`（含 Upgrade）、`/themes/`；隔离联调用 `PI_MOBILE_DEV_BACKEND_PORT=4790 npm run dev:frontend -- --port 4799`，上游另行启动。Vite 不向 bundle 暴露这个变量。

## 切换与回滚

- 后端启动时选择前端：`PI_MOBILE_WEB=auto`（默认）在 `frontend/dist` 有完整入口时选择 React，否则用旧 `web/`；`PI_MOBILE_WEB=react` 强制 React，构建不存在时拒绝启动；`PI_MOBILE_WEB=legacy` 强制回滚。选择在**后端启动**时完成，不改正在运行的服务。发布应先构建验证，再按现有流程重启，避免就地覆写正在被服务的构建。
- React 发布输出固定 `/index.html`、`/app.js`、`/styles.css`，其他 chunks 为哈希文件；原 `/api/android-shell` 同时打包它们和仓库主题。APK 的原生重连、分片 ACK、通知和快照格式均未改动。浏览器 SW 由 Vite 注入构建清单，仅缓存页面与静态资源，不缓存 API/令牌；Android WebView 禁用 SW。
- `web/` 不再是新业务开发入口。先保留它验证兼容、支持 `PI_MOBILE_WEB=legacy` 与 `/api/theme-pack` 的参考源码文件；不要删掉后两者的依赖。含设备令牌的 APK 只留在本地，`/api/apk`（兼容别名 `/pimobile.apk`）鉴权后返回 Android 构建产物。
- 若在旧后端上用 Vite 开发，只支持原有 wire 能力；同目录强制新建与并发明确关联使用新版后端的可选 `requestId`。用 `#/chat?cwd=…&session=…` 恢复目标，不依赖服务器全局快照，令牌从外层 query 提取并移除。

## 验收

```bash
npm run test                    # 旧版真实后端套件，只允许隔离端口，默认 4790
CHROME_BIN=/path/to/chrome node test/react-frontend-browser.mjs
```

浏览器集成需本机提供 `puppeteer-core` 和 Chromium，使用隔离端口 4790、临时 HOME、确定性本地模型流；覆盖流式/回放、工具跨轮、双会话草稿、滚动、主题交互、PWA 离线和用 Chrome 模拟 APK 桥接。两套集成测试都占 4790，需串行运行。Android 模拟不能替代物理设备验收。
