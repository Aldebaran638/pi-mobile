// Self-check for the upstream-disconnect sampler: timestamps, secrets, growth, correlated evidence.
// Usage: node tools/n04-selfcheck.mjs [diagnostics-dir]
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? path.join(process.env.HOME ?? "", ".pi-mobile/diagnostics");
const LIMIT = 4 * 1024 * 1024;
const SECRET = /\b(authorization|bearer\s+\S+|api[_-]?key|token=\S+|sk-[A-Za-z0-9]{8,})\b/i;
const TIME = /^\[?\u001b?\[?[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+[+-][0-9]{2}:[0-9]{2}/;

const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".log")) : [];
const problems = [];
let lines = 0;
let stamped = 0;
for (const name of files) {
	const full = path.join(dir, name);
	const text = fs.readFileSync(full, "utf8");
	const rows = text.split("\n").filter(Boolean);
	lines += rows.length;
	stamped += rows.filter((row) => TIME.test(row.replace(/\u001b\[[0-9;]*m/g, ""))).length;
	const secret = rows.find((row) => SECRET.test(row));
	if (secret) problems.push(`${name}: 可能包含凭据 → ${secret.slice(0, 80)}`);
	const size = fs.statSync(full).size;
	if (size > LIMIT) problems.push(`${name}: ${(size / 1024 / 1024).toFixed(1)} MB，超过 ${LIMIT / 1024 / 1024} MB 未轮转`);
}
if (!files.length) problems.push(`${dir}: 没有任何采样文件`);
if (lines && stamped / lines < 0.95) problems.push(`带时间戳的行只有 ${stamped}/${lines}，无法按时间对齐`);

const report = [
	`目录 ${dir}`,
	`文件 ${files.length} 个 · ${lines} 行 · 带时间戳 ${stamped} 行`,
	...files.map((name) => `  ${name} · ${(fs.statSync(path.join(dir, name)).size / 1024).toFixed(0)} KB`),
];
console.log(report.join("\n"));
if (problems.length) {
	console.error(problems.map((row) => `问题：${row}`).join("\n"));
	process.exit(1);
}
console.log("PASS 采样自查：时间可对齐、未发现凭据、容量在限内");
