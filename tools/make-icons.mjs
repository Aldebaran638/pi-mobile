// Generates PNG icons for the PWA (no dependencies, manual PNG encoder).
import { deflateSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";

const CRC_TABLE = (() => {
	const t = new Int32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c;
	}
	return t;
})();

function crc32(buf) {
	let c = ~0;
	for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return ~c >>> 0;
}

function chunk(type, data) {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const td = Buffer.concat([Buffer.from(type), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(td));
	return Buffer.concat([len, td, crc]);
}

function makePng(size, pixelFn) {
	const stride = size * 4 + 1;
	const raw = Buffer.alloc(size * stride);
	for (let y = 0; y < size; y++) {
		raw[y * stride] = 0; // filter: none
		for (let x = 0; x < size; x++) {
			const [r, g, b, a] = pixelFn(x, y);
			const o = y * stride + 1 + x * 4;
			raw[o] = r;
			raw[o + 1] = g;
			raw[o + 2] = b;
			raw[o + 3] = a;
		}
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0);
	ihdr.writeUInt32BE(size, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 6; // RGBA
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", ihdr),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// pi glyph coverage at (u, v) in [0,1]². 1 = inside.
function glyph(u, v) {
	// top bar
	if (u >= 0.18 && u <= 0.82 && v >= 0.26 && v <= 0.345) return 1;
	// left serif drop on the bar
	if (u >= 0.18 && u <= 0.245 && v >= 0.345 && v <= 0.43) return 1;
	// left leg (slightly leaning right toward the bottom)
	const lx0 = 0.285 + (v - 0.345) * 0.10;
	const lx1 = lx0 + 0.078;
	if (v >= 0.3 && v <= 0.78 && u >= lx0 && u <= lx1) return 1;
	// right leg (straight, ends a bit higher)
	if (u >= 0.6 && u <= 0.678 && v >= 0.3 && v <= 0.7) return 1;
	return 0;
}

function makeIcon(size, { maskable = false } = {}) {
	const bgTop = [24, 32, 58];
	const bgBottom = [10, 13, 26];
	const glyphColor = [236, 240, 255];
	const safe = maskable ? 0.86 : 1.0; // maskable: keep glyph inside 80% safe zone
	const scale = maskable ? 0.62 : 0.88;
	const pixel = (x, y) => {
		// 2x2 supersampling for smooth edges
		let g = 0;
		for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
			const px = (x + sx) / size;
			const py = (y + sy) / size;
			const u = (px - 0.5) / safe + 0.5;
			const v = (py - 0.5) / safe + 0.5;
			const uu = (u - 0.5) / scale + 0.5;
			const vv = (v - 0.5) / scale + 0.5;
			g += glyph(uu, vv);
		}
		const t = g / 4;
		const bg = mix(bgTop, bgBottom, y / size);
		const r = Math.round(lerp(bg[0], glyphColor[0], t));
		const gg = Math.round(lerp(bg[1], glyphColor[1], t));
		const b = Math.round(lerp(bg[2], glyphColor[2], t));
		return [r, gg, b, 255];
	};
	return makePng(size, pixel);
}

// 图标是 PWA 静态资源，写在 Vite 的 public 目录里，构建时原样进 dist。
const outDir = path.join(import.meta.dirname, "..", "frontend", "public");
fs.mkdirSync(outDir, { recursive: true });
const targets = [
	["icon-192.png", 192, {}],
	["icon-512.png", 512, {}],
	["icon-maskable-512.png", 512, { maskable: true }],
	["apple-touch-icon.png", 180, {}],
];
for (const [name, size, opts] of targets) {
	fs.writeFileSync(path.join(outDir, name), makeIcon(size, opts));
	console.log("wrote", name, size);
}
