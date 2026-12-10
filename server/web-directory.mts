import { statSync } from "node:fs";
import path from "node:path";

export function selectWebDirectory(root: string, mode = "auto") {
	const legacy = path.join(root, "web");
	const built = path.join(root, "frontend", "dist");
	if (mode === "legacy") return legacy;
	if (mode !== "auto" && mode !== "react") throw new Error("PI_MOBILE_WEB must be auto, legacy or react");
	const ready = ["index.html", "app.js", "styles.css"].every((name) => {
		const file = statSync(path.join(built, name), { throwIfNoEntry: false });
		return !!file?.isFile() && file.size > 0;
	});
	if (ready) return built;
	if (mode === "react") throw new Error("React frontend is not built. Run npm run build:frontend.");
	return legacy;
}
