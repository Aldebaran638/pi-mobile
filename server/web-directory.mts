// 选择后端要服务的静态目录：只有 React 构建产物（frontend/dist）。
// 构建缺失时在启动期失败，而不是悄悄回退到别的前端——静默回退会让人以为改动没生效。
import { statSync } from "node:fs";
import path from "node:path";

export function selectWebDirectory(root: string, mode = "auto") {
	if (mode !== "auto" && mode !== "react") throw new Error("PI_MOBILE_WEB must be auto or react");
	const built = path.join(root, "frontend", "dist");
	const ready = ["index.html", "app.js", "styles.css"].every((name) => {
		const file = statSync(path.join(built, name), { throwIfNoEntry: false });
		return !!file?.isFile() && file.size > 0;
	});
	if (!ready) throw new Error("React frontend is not built. Run npm run build:frontend.");
	return built;
}