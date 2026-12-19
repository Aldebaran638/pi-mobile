// 文件下载的服务端契约测试(需要 run-test.sh 起好的测试服务)。
// 覆盖: 会话 cwd 内的文件可下载、cwd 之外的文件同样可下载(用户要求不限制目录)、不存在的文件仍然 404。
// 运行: PI_MOBILE_TEST_PORT=4785 node test/file-access-test.mjs
import fs from "node:fs";
import { WebSocket } from "ws";

const TOKEN = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const PORT = process.env.PI_MOBILE_TEST_PORT || 4781;
const CWD = "/tmp/pi-file-access-test";
const results = [];
const check = (name, ok, extra) => { results.push([name, !!ok]); console.log((ok ? "PASS" : "FAIL"), name, extra ?? ""); };

fs.rmSync(CWD, { recursive: true, force: true });
fs.mkdirSync(CWD, { recursive: true });
fs.writeFileSync(`${CWD}/inside.txt`, "INSIDE\n");
// cwd 之外的同名文件，用绝对路径请求；这就是 AI 把截图写到 /tmp 的场景。
const outside = `/tmp/pi-file-access-outside-${process.pid}.png`;
fs.writeFileSync(outside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
await new Promise((resolve, reject) => {
	ws.on("message", (raw) => {
		if (JSON.parse(String(raw)).type === "hello") resolve();
	});
	ws.on("open", () => ws.send(JSON.stringify({ type: "open", cwd: CWD })));
	setTimeout(() => reject(new Error("no hello")), 20000);
});

// 不带 sessionFile 时服务端按自身 cwd 解析相对路径；这里统一用绝对路径，避免依赖 hello 的形状。
const get = async (path) => {
	const url = `http://127.0.0.1:${PORT}/api/file?token=${TOKEN}&path=${encodeURIComponent(path)}`;
	const res = await fetch(url);
	return { status: res.status, text: await res.text() };
};

const inside = await get(`${CWD}/inside.txt`);
check("cwd 内的文件可下载", inside.status === 200 && inside.text === "INSIDE\n", `status ${inside.status}`);

const outsideRes = await get(outside);
check("cwd 之外的文件同样可下载", outsideRes.status === 200, `status ${outsideRes.status}`);

const homeFile = await get("/etc/hostname");
check("cwd 之外的绝对路径可读", homeFile.status === 200, `status ${homeFile.status}`);

const missing = await get(`${CWD}/missing.txt`);
check("不存在的文件仍然 404", missing.status === 404, `status ${missing.status}`);

const noToken = await fetch(`http://127.0.0.1:${PORT}/api/file?path=${encodeURIComponent(`${CWD}/inside.txt`)}`);
check("无 token 仍然被拒", noToken.status === 401 || noToken.status === 403, `status ${noToken.status}`);

fs.rmSync(outside, { force: true });
fs.rmSync(CWD, { recursive: true, force: true });
ws.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);