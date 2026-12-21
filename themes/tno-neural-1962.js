// TNO · 神经核控 1962 (tno-neural-1962) — π Mobile 主题插件
// 深度还原 TNO 原版美学：厚重暗钢倒角机箱 + 墨青示波器网格 CRT 屏 + 青/荧光绿/珊瑚红三色语义 + 尖角锯齿进度条 + 双色线框图标 + 保留冷战编程四形态 π 核心。
(() => {
	const ID = "tno-neural-1962";

	const effortBar = (level) => {
		if (level >= 6) {
			// Lv.6 MAX 一级战备超频态：珊瑚红核辐射警示超频框 + 高压闪电核心 + 上下等离子弧
			return [
				'<g class="tno-ov-brk" stroke="var(--red)">',
				'<polyline points="0.8,6.6 0.8,3.2 4.6,3.2" fill="none" stroke-width="1.4"/>',
				'<polyline points="19.4,3.2 23.2,3.2 23.2,6.6" fill="none" stroke-width="1.4"/>',
				'<polyline points="0.8,17.4 0.8,20.8 4.6,20.8" fill="none" stroke-width="1.4"/>',
				'<polyline points="19.4,20.8 23.2,20.8 23.2,17.4" fill="none" stroke-width="1.4"/>',
				'</g>',
				'<path class="tno-ov-arc tno-ov-top" d="M7.2 3.8L11.2 1.8L15.2 3.8" fill="none" stroke="var(--red)" stroke-width="1.35" stroke-linecap="square"/>',
				'<path class="tno-ov-arc tno-ov-bot" d="M7.2 20.2L11.2 22.2L15.2 20.2" fill="none" stroke="var(--red)" stroke-width="1.35" stroke-linecap="square"/>',
				'<polygon points="2.2,6 18.8,6 20.2,7.4 20.2,16.6 18.8,18 2.2,18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
				'<rect x="20.6" y="9.2" width="2.2" height="5.6" fill="var(--red)" stroke="none"/>',
				'<rect class="tno-ov-core" x="4.0" y="7.8" width="14.2" height="8.4" fill="var(--red)" stroke="none" opacity="0.22"/>',
				'<polygon class="tno-ov-bolt" points="12.6,6.8 7.4,12.7 11.1,12.7 9.8,17.3 15.2,11.2 11.5,11.2" fill="var(--red)" stroke="none"/>',
			].join("");
		}
		const bars = [0, 1, 2, 3, 4].map((i) => {
			const x = (4.2 + i * 2.9).toFixed(1);
			const active = i < level;
			const fill = active ? (i === 4 ? "var(--yellow)" : "currentColor") : "currentColor";
			return `<rect x="${x}" y="8.2" width="2.1" height="7.6" fill="${fill}" stroke="none" opacity="${active ? "1" : "0.18"}"/>`;
		}).join("");
		return `<polygon points="2.2,6 18.8,6 20.2,7.4 20.2,16.6 18.8,18 2.2,18" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="20.6" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/>${bars}`;
	};

	// v3 思考强度：偏振虹彩 · 真菌菌丝调节盘。
	// 交互契约与 v2.3 完全一致（拖拽 / 轻点落档 / 滚轮 / 方向键 / Escape / locked / 卸载清理），
	// 只把"静态星网 SVG"换成按档位生长的 canvas 菌丝：相位解耦、档位指数阻尼、统一位移场。
	const SYN_CODES = { off: "OFF", minimal: "MIN", low: "LOW", medium: "MED", high: "HI", xhigh: "XH", max: "MAX" };
	const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);
	const smoothstep = (edge0, edge1, value) => {
		const t = clamp01((value - edge0) / (edge1 - edge0 || 1));
		return t * t * (3 - 2 * t);
	};
	const hex2rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
	const mixHex = (a, b, t) => {
		const from = hex2rgb(a), to = hex2rgb(b);
		return `rgb(${Math.round(from[0] + (to[0] - from[0]) * t)},${Math.round(from[1] + (to[1] - from[1]) * t)},${Math.round(from[2] + (to[2] - from[2]) * t)})`;
	};
	// 六条主枝的偏振色相（暗夜 CRT / 1962 解密档案纸），按 rootId % 6 分配
	const SYN_PRISM = {
		dark: ["#54dcd3", "#52b6f0", "#8796f5", "#c88ce8", "#e28496", "#56cfa0"],
		light: ["#0e6e68", "#1d5d85", "#424f8c", "#6f4b82", "#9c4858", "#1e6e52"],
	};
	// Π 核与 HUD 的连续变色序列（OFF → MAX）
	const SYN_CORE = {
		dark: ["#4e6e72", "#54dcd3", "#52b6f0", "#8796f5", "#c88ce8", "#eb849c"],
		light: ["#7b7565", "#0e6e68", "#1d5d85", "#424f8c", "#6f4b82", "#9e3f56"],
	};
	const SYN_CORE_SEED = { dark: "#8cf8f0", light: "#0c5c58" };
	const SYN_PAPER = {
		dark: { bg: "#030809", grid: "rgba(42,93,96,0.16)", scale: "rgba(42,93,96,0.34)" },
		light: { bg: "#e6dfd0", grid: "rgba(143,135,115,0.14)", scale: "rgba(143,135,115,0.28)" },
	};

// v3 思考强度：偏振虹彩 · 真菌菌丝调节盘。
	// 交互契约与 v2.3 完全一致（拖拽 / 轻点落档 / 滚轮 / 方向键 / Escape / locked / 卸载清理），
	// 只把"静态星网 SVG"换成按档位生长的 canvas 菌丝：相位解耦、档位指数阻尼、统一位移场。
	function renderSynapse(ctx) {
		const levels = ctx.levels.length ? ctx.levels : ["off"];
		const maxIdx = Math.max(0, levels.length - 1);
		const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
		const light = document.documentElement.dataset.theme === "light";
		const palette = SYN_PRISM[light ? "light" : "dark"];
		const coreSeq = SYN_CORE[light ? "light" : "dark"];
		const coreSeed = SYN_CORE_SEED[light ? "light" : "dark"];
		const paper = SYN_PAPER[light ? "light" : "dark"];

		const root = document.createElement("div");
		root.className = "tno-syn";
		const stage = document.createElement("div");
		stage.className = "tno-syn-stage";
		stage.tabIndex = 0;
		stage.setAttribute("role", "slider");
		stage.setAttribute("aria-label", "思考强度");
		stage.setAttribute("aria-valuemin", "0");
		stage.setAttribute("aria-valuemax", String(maxIdx));
		const canvas = document.createElement("canvas");
		canvas.className = "tno-syn-canvas";
		canvas.setAttribute("aria-hidden", "true");
		stage.append(canvas);
		const board = canvas.getContext("2d");
		const dpr = Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, 2);

		// HUD：左上档位简码，右上等量荧光管微点
		const code = document.createElement("span");
		code.className = "tno-syn-code";
		const dots = document.createElement("span");
		dots.className = "tno-syn-dots";
		const pips = [];
		for (let i = 0; i < levels.length; i++) {
			const pip = document.createElement("i");
			dots.append(pip);
			pips.push(pip);
		}
		stage.append(code, dots);
		// 底边游丝 + 方角游标
		const wire = document.createElement("div");
		wire.className = "tno-syn-wire";
		const cursor = document.createElement("i");
		wire.append(cursor);
		stage.append(wire);
		// 刻度行：每档一根无字方角短杠，点一下直达
		const detents = document.createElement("div");
		detents.className = "tno-syn-detents";
		const bars = [];
		levels.forEach((level, index) => {
			const bar = document.createElement("button");
			bar.type = "button";
			bar.className = "tno-syn-bar";
			const label = `思考强度 ${index + 1}/${levels.length}`;
			bar.setAttribute("aria-label", label);
			bar.title = label;
			bar.addEventListener("click", () => commitAt(index));
			detents.append(bar);
			bars.push(bar);
		});
		root.append(stage, detents);
		ctx.container.append(root);

		let display = Number.isFinite(ctx.initialIndex) ? ctx.initialIndex : 0;
		let target = display;
		let frame = 0;
		let dragging = false;
		let moved = false;
		let startX = 0;
		let startFloat = 0;
		let lastIdx = -1;
		let perStep = 24;
		// 绘制用状态：两个相位各自累加，永远不用 t * intensity（否则切档会让枝条整体抽搐）
		let smoothLevel = display;
		let breathPhase = 0;
		let wavePhase = 0;
		let lastStamp = 0;
		let width = 0;
		let height = 0;
		let strands = [];

		const radius = () => Math.min(width, height) * 0.5;
		// 确定性伪随机：同一个盘每次打开都是同一株菌丝
		const makeRandom = (seed) => () => {
			seed = (seed * 1664525 + 1013904223) % 4294967296;
			return seed / 4294967296;
		};

		const buildMycelium = () => {
			const random = makeRandom(1962);
			strands = [];
			const cx = width / 2, cy = height / 2;
			// 反推 5 代菌丝的可用尺度：水平按 1.24 拉展、垂直按 0.8 压扁，各留 6px 边距，
			// 视窗变窄时枝条跟着缩，不会顶到边框被裁。
			const unit = Math.min((width / 2 - 6) / 0.87, (height / 2 - 6) / 0.54);
			const grow = (x, y, angle, length, gen, order, rootId) => {
				// 水平略拉展：横向视窗里菌丝才铺得开，纵向压一点不顶到上下边框
				const ex = x + Math.cos(angle) * length * 1.24;
				const ey = y + Math.sin(angle) * length * 0.8;
				const nx = -Math.sin(angle), ny = Math.cos(angle);
				const bend = (random() - 0.5) * length * 0.52;
				const node = {
					rootId, gen, order,
					p0: { x, y },
					ctrl: { x: (x + ex) / 2 + nx * bend, y: (y + ey) / 2 + ny * bend },
					p1: { x: ex, y: ey },
					u: 0,
					children: [],
				};
				strands.push(node);
				if (gen >= 5) return node;
				// 段数收着长：手机上每帧要重画的曲线不能无限膨胀
				const kids = gen === 1 ? 3 : 2;
				for (let i = 0; i < kids; i++) {
					const spread = (i - (kids - 1) / 2) * (0.46 + random() * 0.26);
					const drift = (random() - 0.5) * 0.24;
					node.children.push(grow(ex, ey, angle + spread + drift, length * (0.64 + random() * 0.14), gen + 1, order + random() * 0.26, rootId));
				}
				return node;
			};
			for (let i = 0; i < 6; i++) {
				const angle = (Math.PI * 2 * i) / 6 - Math.PI / 2;
				grow(cx + Math.cos(angle) * unit * 0.1, cy + Math.sin(angle) * unit * 0.1, angle, unit * 0.25, 1, 0, i);
			}
			void random;
		};

		// 统一位移场：父子共用同一个连续函数，关节因此 100% 咬合、不会撕开
		const displace = (x, y, amp) => ({
			x: x + Math.sin(x * 0.029 + breathPhase) * Math.cos(y * 0.024 + breathPhase * 0.7) * amp,
			y: y + Math.cos(x * 0.021 - breathPhase * 0.9) * Math.sin(y * 0.031 - breathPhase * 0.5) * amp,
		});
		const bezierAt = (p0, ctrl, p1, t) => {
			const inv = 1 - t;
			return {
				x: inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p1.x,
				y: inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p1.y,
			};
		};

		const coreColorAt = (value) => {
			const x = Math.max(0, Math.min(coreSeq.length - 1, (maxIdx ? value / maxIdx : 0) * (coreSeq.length - 1)));
			const i = Math.floor(x), f = x - i;
			return mixHex(coreSeq[i], coreSeq[Math.min(coreSeq.length - 1, i + 1)], f);
		};

		// 底纹：网格 + 中心十字轴线 + 等距微刻度 + 底部左右角标
		const paintPaper = () => {
			board.fillStyle = paper.bg;
			board.fillRect(0, 0, width, height);
			board.strokeStyle = paper.grid;
			board.lineWidth = 0.5;
			const gap = 18;
			board.beginPath();
			for (let x = gap; x < width; x += gap) {
				board.moveTo(x, 0);
				board.lineTo(x, height);
			}
			for (let y = gap; y < height; y += gap) {
				board.moveTo(0, y);
				board.lineTo(width, y);
			}
			board.stroke();
			board.strokeStyle = paper.scale;
			board.beginPath();
			board.moveTo(0, height / 2);
			board.lineTo(width, height / 2);
			board.moveTo(width / 2, 0);
			board.lineTo(width / 2, height);
			// 微刻度：横轴每 9px 一格，中心两侧对称
			for (let x = width / 2 - 9; x > 0; x -= 9) {
				const h = Math.abs(x - width / 2) % 36 < 9 ? 4 : 2;
				board.moveTo(x, height / 2 - h);
				board.lineTo(x, height / 2 + h);
				board.moveTo(width - x, height / 2 - h);
				board.lineTo(width - x, height / 2 + h);
			}
			board.stroke();
			// 底部角标
			board.strokeStyle = paper.scale;
			board.beginPath();
			for (const [x, dir] of [[6, 1], [width - 6, -1]]) {
				board.moveTo(x, height - 12);
				board.lineTo(x, height - 6);
				board.lineTo(x + 6 * dir, height - 6);
			}
			board.stroke();
		};

		const paintStrand = (node, fromX, fromY) => {
			const shiftX = fromX - node.p0.x, shiftY = fromY - node.p0.y;
			const p0 = { x: node.p0.x + shiftX, y: node.p0.y + shiftY };
			const ctrl = { x: node.ctrl.x + shiftX, y: node.ctrl.y + shiftY };
			const p1 = { x: node.p1.x + shiftX, y: node.p1.y + shiftY };
			const u = node.u;
			const end = bezierAt(p0, ctrl, p1, Math.max(u, 0.0001));
			if (u > 0.012) {
				const mid = bezierAt(p0, ctrl, p1, u * 0.5);
				const dist = Math.hypot(mid.x - width / 2, mid.y - height / 2);
				const amp = 1.38 * Math.min(1, dist / Math.max(1, radius()));
				// 余辉微澜：只改线自己的明度，不画粒子
				const wave = Math.max(0, Math.sin(wavePhase * 1.95 - dist * 0.044)) * 0.26;
				const base = palette[node.rootId % palette.length];
				board.lineWidth = Math.max(0.48, 1.56 - (node.gen - 1) * 0.25);
				board.lineCap = "round";
				board.strokeStyle = node.gen <= 2
					? (() => {
						const grad = board.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
						grad.addColorStop(0, mixHex(base, coreSeed, node.gen === 1 ? 0.55 : 0.24));
						grad.addColorStop(1, base);
						return grad;
					})()
					: base;
				board.globalAlpha = Math.min(1, 0.34 + 0.66 * u + wave);
				// 只给粗一点的前两代加光晕：细线加了也看不见，只是白白拉高每帧开销
				board.shadowBlur = light || node.gen > 2 ? 0 : node.gen <= 2 ? 3.5 : 2;
				board.shadowColor = base;
				board.beginPath();
				const steps = 10;
				for (let i = 0; i <= steps; i++) {
					const point = bezierAt(p0, ctrl, p1, Math.max(u, 0.0001) * (i / steps));
					const moved = displace(point.x, point.y, amp);
					if (i === 0) board.moveTo(moved.x, moved.y);
					else board.lineTo(moved.x, moved.y);
				}
				board.stroke();
				board.shadowBlur = 0;
				board.globalAlpha = 1;
			}
			for (const child of node.children) paintStrand(child, end.x, end.y);
		};

		// 六边形 1962 遮罩底框 + 平头方角 Π
		const paintCore = () => {
			const cx = width / 2, cy = height / 2;
			const r = Math.min(width, height) * 0.19;
			const tint = coreColorAt(smoothLevel);
			board.save();
			board.beginPath();
			for (let i = 0; i < 6; i++) {
				const angle = (Math.PI / 3) * i - Math.PI / 2;
				const x = cx + Math.cos(angle) * r, y = cy + Math.sin(angle) * r * 0.92;
				i ? board.lineTo(x, y) : board.moveTo(x, y);
			}
			board.closePath();
			board.fillStyle = paper.bg;
			board.fill();
			board.strokeStyle = tint;
			board.lineWidth = 1.4;
			board.lineCap = "butt";
			board.join = "miter";
			board.shadowColor = tint;
			board.shadowBlur = light ? 0 : 3 + (maxIdx ? smoothLevel / maxIdx : 0) * 5;
			board.stroke();
			board.shadowBlur = 0;
			// Π 字符：三笔平头方角线
			const h = r * 0.62, w = r * 0.5;
			board.strokeStyle = tint;
			board.lineWidth = 1.6;
			board.beginPath();
			board.moveTo(cx - w, cy - h / 2);
			board.lineTo(cx + w, cy - h / 2);
			board.moveTo(cx - w * 0.56, cy - h / 2);
			board.lineTo(cx - w * 0.56, cy + h / 2);
			board.moveTo(cx + w * 0.56, cy - h / 2);
			board.lineTo(cx + w * 0.56, cy + h / 2);
			board.stroke();
			board.restore();
		};

		const paint = () => {
			if (!width || !height) return;
			board.setTransform(dpr, 0, 0, dpr, 0, 0);
			board.clearRect(0, 0, width, height);
			paintPaper();
			const span = maxIdx || 1;
			const scaled = (smoothLevel / span) * 5;
			for (const node of strands) node.u = smoothstep(node.gen - 1 + node.order, node.gen - 1 + node.order + 0.86, scaled);
			board.save();
			for (const node of strands) if (node.gen === 1) paintStrand(node, node.p0.x, node.p0.y);
			board.restore();
			paintCore();
			// --syn 同步驱动 HUD（档位码 / 方点 / 游标）与第 1 代起笔色
			root.style.setProperty("--syn", coreColorAt(smoothLevel));
		};

		const resize = () => {
			const rect = canvas.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			width = rect.width;
			height = rect.height;
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			buildMycelium();
			paint();
		};
		const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(resize);
		observer?.observe(canvas);
		resize();

		const nearestOf = (value) => Math.max(0, Math.min(maxIdx, Math.round(value)));
		const colorOf = (index) => ctx.colors[Math.max(0, Math.min(ctx.colors.length - 1, index))] || coreSeed;

		// paint 老名字留给交互层：只更新 HUD 与 aria，绘制交给帧循环（reduced 时单帧重绘）
		const sync = (floatIdx) => {
			const nearest = nearestOf(floatIdx);
			root.style.setProperty("--syn", colorOf(nearest));
			root.classList.toggle("max", nearest === maxIdx && maxIdx > 0);
			const ratio = maxIdx ? floatIdx / maxIdx : 0;
			cursor.style.left = `calc(${(ratio * 100).toFixed(2)}% - 2.5px)`;
			code.textContent = SYN_CODES[levels[nearest]] ?? String(nearest + 1);
			pips.forEach((pip, index) => pip.classList.toggle("on", index <= nearest));
			bars.forEach((bar, index) => bar.classList.toggle("on", index === nearest));
			stage.setAttribute("aria-valuenow", String(nearest));
			stage.setAttribute("aria-valuetext", levels[nearest] || "");
			if (nearest !== lastIdx) {
				lastIdx = nearest;
				ctx.onPreview(nearest);
				if (dragging && typeof navigator.vibrate === "function") navigator.vibrate(6);
			}
			if (reduced) { smoothLevel = floatIdx; paint(); }
		};

		const tick = (stamp) => {
			frame = 0;
			const dt = lastStamp ? Math.min(0.05, (stamp - lastStamp) / 1000) : 0.016;
			lastStamp = stamp;
			const diff = target - display;
			const ease = dragging ? 0.36 : 0.22;
			display += diff * ease;
			// 相位按各自的速率累加，与档位无关：切档只改强度系数，不会让已有相位跳变
			const intensity = maxIdx ? display / maxIdx : 0;
			breathPhase += dt * (0.38 + intensity * 0.18);
			wavePhase += dt * (0.5 + intensity * 0.36);
			smoothLevel += (display - smoothLevel) * (1 - Math.exp(-dt * 4));
			const settled = Math.abs(target - display) < 0.004 && Math.abs(display - smoothLevel) < 0.004;
			if (settled) {
				display = target;
				smoothLevel = target;
				sync(display);
				paint();
				lastStamp = 0;
				if (!dragging) ctx.onCommit(nearestOf(display));
				return;
			}
			sync(display);
			paint();
			frame = requestAnimationFrame(tick);
		};
		const drive = () => { if (!frame && !reduced) { lastStamp = 0; frame = requestAnimationFrame(tick); } };
		const commitAt = (index) => {
			const next = Math.max(0, Math.min(maxIdx, index));
			if (reduced) {
				display = target = next;
				lastIdx = -1;
				sync(display);
				ctx.onCommit(next);
				return;
			}
			target = next;
			drive();
		};
		const stepBy = (delta) => {
			const from = Math.round(target);
			const next = Math.max(0, Math.min(maxIdx, from + delta));
			if (next === from) return;
			target = next;
			if (reduced) { display = next; sync(display); ctx.onCommit(next); return; }
			drive();
		};

		const onDown = (event) => {
			if (event.button !== undefined && event.button !== 0) return;
			dragging = true;
			moved = false;
			startX = event.clientX;
			startFloat = target;
			perStep = Math.max(14, stage.getBoundingClientRect().width / Math.max(1, maxIdx));
			try { stage.setPointerCapture(event.pointerId); } catch { /* 合成指针没有活动指针可捕获 */ }
			if (!frame) { display = target; smoothLevel = target; sync(display); paint(); }
		};
		const onMove = (event) => {
			if (!dragging) return;
			const dx = event.clientX - startX;
			if (!moved && Math.abs(dx) > 4) moved = true;
			if (!moved) return;
			event.preventDefault();
			target = Math.max(0, Math.min(maxIdx, startFloat + dx / perStep));
			if (reduced) { display = target; sync(display); return; }
			drive();
		};
		const onUp = (event) => {
			if (!dragging) return;
			dragging = false;
			try { stage.releasePointerCapture(event.pointerId); } catch { /* 同上 */ }
			if (!moved) {
				const rect = stage.getBoundingClientRect();
				commitAt(Math.round(((event.clientX - rect.left) / Math.max(1, rect.width)) * maxIdx));
				return;
			}
			target = nearestOf(target);
			if (reduced) { display = target; sync(display); ctx.onCommit(target); return; }
			drive();
		};
		const onCancelUp = () => { if (dragging) { dragging = false; target = nearestOf(target); drive(); } };
		const onWheel = (event) => {
			event.preventDefault();
			stepBy(event.deltaY > 0 ? 1 : -1);
		};
		const onKey = (event) => {
			if (event.key === "ArrowRight" || event.key === "ArrowUp") { event.preventDefault(); stepBy(1); }
			else if (event.key === "ArrowLeft" || event.key === "ArrowDown") { event.preventDefault(); stepBy(-1); }
			else if (event.key === "Escape") { event.preventDefault(); ctx.onCancel(); }
		};
		if (maxIdx > 0) {
			stage.addEventListener("pointerdown", onDown);
			stage.addEventListener("pointermove", onMove);
			stage.addEventListener("pointerup", onUp);
			stage.addEventListener("pointercancel", onCancelUp);
			stage.addEventListener("wheel", onWheel, { passive: false });
		} else {
			root.classList.add("locked");
			stage.removeAttribute("aria-valuenow");
			stage.setAttribute("aria-disabled", "true");
		}
		stage.addEventListener("keydown", onKey);
		display = target = smoothLevel = Math.max(0, Math.min(maxIdx, display));
		sync(display);

		return () => {
			if (frame) cancelAnimationFrame(frame);
			observer?.disconnect();
			stage.removeEventListener("pointerdown", onDown);
			stage.removeEventListener("pointermove", onMove);
			stage.removeEventListener("pointerup", onUp);
			stage.removeEventListener("pointercancel", onCancelUp);
			stage.removeEventListener("wheel", onWheel);
			stage.removeEventListener("keydown", onKey);
			root.remove();
		};
	}

	const plugin = {
		id: ID,
		name: "TNO · 神经核控 1962",
		swatch: "#54dcd3",
		tokens: {
			common: {
				// 滚动条：胶囊细杆（悬停转电光青）
				"--scrollbar-size": "10px",
				"--scrollbar-gap": "2px",
				"--scrollbar-radius": "999px",
				"--scrollbar-thumb-hover": "var(--accent)",
				"--scrollbar-track": "transparent",

				// 机箱面板一律直角：输入框、用户消息、弹层、队列、权限格、
				// 模型行都走这四个令牌。--radius-pill 保留给圆点、刻度胶囊与滚动条
				"--radius-sm": "0px",
				"--radius": "0px",
				"--radius-md": "0px",
				"--radius-lg": "0px",
				"--radius-pill": "999px",
			},
			dark: {
				// 滚动条滑块：主色的低透明度版，悬停再转实心主色
				"--scrollbar-thumb": "rgba(84, 220, 211, 0.34)",
				// 原版 TNO 三色荧光管体系：电光青主色 + 荧光薄荷绿状态 + 复古珊瑚红警示
				"--accent": "#54dcd3",
				"--accent-strong": "#229c94",
				"--pi-spark": "#8afff5",
				"--accent-bg": "#0a2528",
				"--accent-ink": "#040c0d",
				"--accent-soft": "rgba(84, 220, 211, 0.20)",
				"--caret": "#54dcd3",
				// 深墨青 CRT 屏幕玻璃 + 厚重炭灰暗钢机箱外壳
				"--surface-0": "#040b0d",
				"--surface-1": "#081417",
				"--surface-2": "#181e20",
				"--surface-3": "#242b2e",
				"--user-bg": "#0a1c20",
				"--code-bg": "#030809",
				"--border": "#2a5d60",
				"--border-hover": "#54dcd3",
				"--text": "#d7eeec",
				"--muted": "#729a9c",
				"--green": "#47b884",
				"--red": "#eb6b76",
				"--yellow": "#f2c45a",
				"--green-bg": "#0a2316",
				"--red-bg": "#2b1216",
				"--yellow-bg": "#261e0c",
				"--red-ink": "#ff9ea7",
				"--green-soft": "rgba(71, 184, 132, 0.16)",
				"--yellow-soft": "rgba(242, 196, 90, 0.18)",
			},
			light: {
				"--scrollbar-thumb": "rgba(12, 109, 104, 0.34)",
				// 1962 解密档案纸模式
				"--accent": "#0c6d68",
				"--accent-strong": "#074f4b",
				"--pi-spark": "#14b8a6",
				"--accent-bg": "#d8eae6",
				"--accent-ink": "#f7f3e8",
				"--accent-soft": "rgba(12, 109, 104, 0.15)",
				"--caret": "#0c6d68",
				"--surface-0": "#ece6d6",
				"--surface-1": "#e2dbc8",
				"--surface-2": "#d6ceb9",
				"--surface-3": "#c9c0a9",
				"--user-bg": "#dfd7c3",
				"--code-bg": "#e6dfd0",
				"--border": "#8f8773",
				"--border-hover": "#0c6d68",
				"--text": "#181815",
				"--muted": "#575348",
				"--green": "#197542",
				"--red": "#b5333f",
				"--yellow": "#9a690a",
				"--green-bg": "#dbece1",
				"--red-bg": "#f3dde0",
				"--yellow-bg": "#efe5c9",
				"--red-ink": "#9e1c28",
				"--green-soft": "rgba(25, 117, 66, 0.14)",
				"--yellow-soft": "rgba(154, 105, 10, 0.14)",
			},
		},
		icons: {
			// 48x48 保留：冷战大型机 · 编程指令核 Π（四角火控框 + 代码括号轨 + 3-Bit 寄存器 + 激光扫描线 + 十字锁敌 + 命令行光标）
			pi: [
				'<g class="tno-pi-brk">',
				'<polyline points="3,12 3,3 12,3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
				'<polyline points="36,3 45,3 45,12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
				'<polyline points="45,36 45,45 36,45" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
				'<polyline points="12,45 3,45 3,36" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
				'</g>',
				'<polyline class="tno-pi-code-l" points="8.5,17 5.5,24 8.5,31" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" opacity="0.58"/>',
				'<polyline class="tno-pi-code-r" points="39.5,17 42.5,24 39.5,31" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" opacity="0.58"/>',
				'<rect class="tno-pi-bit b1" x="14" y="6.5" width="4.5" height="2.2" fill="currentColor" stroke="none" opacity="0.45"/>',
				'<rect class="tno-pi-bit b2" x="21.75" y="6.5" width="4.5" height="2.2" fill="currentColor" stroke="none" opacity="0.45"/>',
				'<rect class="tno-pi-bit b3" x="29.5" y="6.5" width="4.5" height="2.2" fill="currentColor" stroke="none" opacity="0.45"/>',
				'<polygon class="tno-pi-body" points="11,12 37,12 37,16.2 32,16.2 32,33.5 34.8,33.5 34.8,36 26.2,36 26.2,33.5 28.2,33.5 28.2,16.2 19.8,16.2 19.8,33.5 21.8,33.5 21.8,36 13.2,36 13.2,33.5 16,33.5 16,16.2 11,16.2" fill="currentColor" stroke="none"/>',
				'<g class="tno-pi-x" opacity="0.5">',
				'<line x1="24" y1="21" x2="24" y2="29" stroke="currentColor" stroke-width="1.4"/>',
				'<line x1="20" y1="25" x2="28" y2="25" stroke="currentColor" stroke-width="1.4"/>',
				'</g>',
				'<line class="tno-pi-scan" x1="10" y1="12.5" x2="38" y2="12.5" stroke="currentColor" stroke-width="1.6" opacity="0"/>',
				'<rect class="tno-pi-cur" x="13.5" y="39.5" width="6" height="2.4" fill="currentColor" stroke="none" opacity="0.82"/>',
			].join(""),

			// 20x20 神经芯片大脑（TNO 双色升级：电光青脑回总线 + 荧光绿/珊瑚红突触节点）
			thinking: [
				'<path class="tno-brain-l" d="M9.6 3.2C7.4 3.2 6.1 4.5 5.9 6.0C4.2 6.3 3.2 7.6 3.5 9.3C2.4 10.1 2.4 12.1 3.7 12.9C3.4 14.5 4.4 15.9 6.0 16.0C6.4 17.2 7.8 17.8 9.6 17.2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>',
				'<path class="tno-cortex" d="M6.4 6.8C7.6 6.8 8.2 7.5 8.2 8.4M5.0 10.4C6.5 10.0 7.6 10.7 8.4 11.4M5.8 13.9C7.0 13.7 7.8 14.2 8.4 14.9" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
				'<line class="tno-spine" x1="10.4" y1="3.4" x2="10.4" y2="17.2" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<polyline class="tno-trace t1" points="10.4,5.4 12.8,5.4 14.6,3.8" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<polyline class="tno-trace t2" points="10.4,8.6 13.6,8.6 15.6,7.4" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<polyline class="tno-trace t3" points="10.4,11.8 14.0,11.8 16.0,12.8" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<polyline class="tno-trace t4" points="10.4,15.0 12.8,15.0 14.6,16.6" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<circle class="tno-node n1" cx="15.8" cy="3.6" r="1.45" fill="var(--pi-spark)" stroke="none"/>',
				'<circle class="tno-node n2" cx="17.1" cy="7.3" r="1.45" fill="currentColor" stroke="none"/>',
				'<circle class="tno-node n3" cx="17.3" cy="13.0" r="1.45" fill="var(--red)" stroke="none"/>',
				'<circle class="tno-node n4" cx="15.8" cy="16.8" r="1.45" fill="currentColor" stroke="none"/>',
			].join(""),

			// 24x24 TNO 双色线框工具组（青色主体 + 珊瑚红/荧光绿点缀，呼应原版情报/科研/经济面板图标）
			tool: {
				// 装甲指令终端：青框 + 荧光绿命令行光标
				bash: [
					'<polygon points="3,4 19,4 21,6 21,20 5,20 3,18" fill="none" stroke="currentColor" stroke-width="1.55"/>',
					'<line x1="3" y1="8" x2="21" y2="8" stroke="currentColor" stroke-width="1.15" opacity="0.6"/>',
					'<rect x="5" y="5.3" width="2" height="1.4" fill="var(--red)" stroke="none"/>',
					'<polyline class="tno-prompt" points="7,11.2 10.8,13.8 7,16.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
					'<rect class="tno-cursor" x="12.8" y="15.2" width="4.8" height="1.8" fill="currentColor" stroke="none"/>',
				].join(""),
				// 机密档案法典（还原 TNO 右上角青书+红书签风格）+ 激光扫描束
				read: [
					'<polygon points="4,3 15.5,3 20,7.5 20,21 4,21" fill="none" stroke="currentColor" stroke-width="1.55"/>',
					'<rect x="13.2" y="3.5" width="2.4" height="5.2" fill="var(--red)" stroke="none"/>',
					'<line x1="7.2" y1="11.5" x2="16.8" y2="11.5" stroke="currentColor" stroke-width="1.25" opacity="0.6"/>',
					'<line x1="7.2" y1="15" x2="16.8" y2="15" stroke="currentColor" stroke-width="1.25" opacity="0.6"/>',
					'<line x1="7.2" y1="18.2" x2="13.2" y2="18.2" stroke="currentColor" stroke-width="1.25" opacity="0.6"/>',
					'<line class="tno-scanbar" x1="5" y1="10" x2="19" y2="10" stroke="currentColor" stroke-width="1.7"/>',
				].join(""),
				// 军工蓝图蚀刻：青框 + 荧光绿蚀刻折线
				write: [
					'<polygon points="4,3.5 16,3.5 20,7.5 20,20.5 4,20.5" fill="none" stroke="currentColor" stroke-width="1.55"/>',
					'<polyline class="tno-beam" points="7.5,14.5 11,11 13.5,13.5 17,9.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square"/>',
					'<rect x="7.5" y="17" width="9" height="1.5" fill="currentColor" stroke="none" opacity="0.6"/>',
				].join(""),
				// 激光矢量刻刀：青刀体 + 珊瑚红切割基线
				edit: [
					'<polygon points="15.2,3.2 20.8,8.8 9.2,20.4 3.6,20.4 3.6,14.8" fill="none" stroke="currentColor" stroke-width="1.55"/>',
					'<line x1="12.6" y1="5.8" x2="18.2" y2="11.4" stroke="var(--red)" stroke-width="1.6"/>',
					'<line class="tno-beam" x1="12" y1="20.4" x2="21" y2="20.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
				].join(""),
				// 雷达示波器搜索：青八角雷达盘 + 荧光绿指针 + 珊瑚红目标回波
				grep: [
					'<polygon points="11,3 17,5.5 19.5,11.5 17,17.5 11,20 5,17.5 2.5,11.5 5,5.5" fill="none" stroke="currentColor" stroke-width="1.5"/>',
					'<line x1="16.5" y1="17" x2="21.5" y2="21.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="square"/>',
					'<line class="tno-sweep" x1="11" y1="11.5" x2="11" y2="5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>',
					'<circle class="tno-ping" cx="14.2" cy="9.2" r="1.55" fill="var(--red)" stroke="none"/>',
				].join(""),
				// 卫星轨道锁敌框：青四角准星 + 珊瑚红中心标靶
				find: [
					'<g class="tno-lock">',
					'<polyline points="3,8 3,3 8,3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="16,3 21,3 21,8" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="21,16 21,21 16,21" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="8,21 3,21 3,16" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'</g>',
					'<rect x="9.2" y="9.2" width="5.6" height="5.6" fill="none" stroke="var(--red)" stroke-width="1.5"/>',
					'<rect x="11.2" y="11.2" width="1.6" height="1.6" fill="var(--red)" stroke="none"/>',
				].join(""),
				// 大型机磁带阵列：青框 + 绿/青/红三色状态总线灯
				ls: [
					'<rect x="3" y="4" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r1" x="5.2" y="5.3" width="2.2" height="1.6" fill="currentColor" stroke="none"/>',
					'<line x1="9.5" y1="6.1" x2="18.5" y2="6.1" stroke="currentColor" stroke-width="1.3"/>',
					'<rect x="3" y="9.9" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r2" x="5.2" y="11.2" width="2.2" height="1.6" fill="currentColor" stroke="none"/>',
					'<line x1="9.5" y1="12" x2="18.5" y2="12" stroke="currentColor" stroke-width="1.3"/>',
					'<rect x="3" y="15.8" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r3" x="5.2" y="17.1" width="2.2" height="1.6" fill="var(--red)" stroke="none"/>',
					'<line x1="9.5" y1="17.9" x2="18.5" y2="17.9" stroke="currentColor" stroke-width="1.3"/>',
				].join(""),
				// 六边形反应堆核心模块：青外环 + 荧光绿内核 + 珊瑚红堆芯
				default: [
					'<polygon class="tno-hex" points="12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<polygon class="tno-core-inner" points="12,7.2 16.2,9.6 16.2,14.4 12,16.8 7.8,14.4 7.8,9.6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect x="10.8" y="10.8" width="2.4" height="2.4" fill="var(--red)" stroke="none"/>',
				].join(""),
			},

			// 7 档核能燃料棒思考强度（1-5 绿/黄燃料棒，6 级珊瑚红核控超频）
			effort: [0, 1, 2, 3, 4, 5, 6].map(effortBar),
			// v2.3 思考强度逐档冷战荧光配色与线宽（暗钢 → 荧光青 → 磷光绿 → 警示琥珀 → 一级战备珊瑚红）
			effortColors: ["#476867", "#2e7f7c", "#54dcd3", "#7ef0e8", "#c9b36b", "#f2c45a", "#eb6b76"],
			effortWidths: [1.4, 1.5, 1.6, 1.75, 1.9, 2.05, 2.2],

			// 三态防爆护盾权限系统（还原 TNO 红锁 / 青盾 / 绿放行三色语义）
			permModes: {
				strict: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="var(--red)" stroke-width="1.6"/><rect x="8.5" y="11" width="7" height="5.2" fill="var(--red)" stroke="none" opacity="0.88"/><path d="M10 11V9.2a2 2 0 0 1 4 0V11" fill="none" stroke="var(--red)" stroke-width="1.6"/>',
				ask: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="9.6,9.2 11,7.8 13.4,7.8 14.6,9.2 14.6,10.8 12,12.4 12,13.8" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="11.1" y="15.4" width="1.8" height="1.8" fill="var(--red)" stroke="none"/>',
				allow: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="var(--accent)" stroke-width="1.6"/><polygon points="13.2,6.8 8.4,12.8 12,12.8 10.8,17.4 15.8,11.2 12.2,11.2" fill="var(--accent)" stroke="none"/>',
			},
			perm: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="10.2" y="10.2" width="3.6" height="3.6" fill="currentColor" stroke="none"/>',

			// 指令三态
			bang: {
				m0: '<polyline points="5,7 11,12 5,17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/><line x1="12.5" y1="17" x2="19.5" y2="17" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
				// 单感叹号：普通！造型，颜色交给 currentColor（跟随主题色）
				m1: '<line x1="12" y1="4.2" x2="12" y2="14.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/><rect x="10.9" y="17" width="2.2" height="2.2" fill="currentColor" stroke="none"/>',
				m2: '<line x1="8.5" y1="4.5" x2="8.5" y2="14.5" stroke="currentColor" stroke-width="2.1"/><rect x="7.4" y="17" width="2.2" height="2.2" fill="currentColor" stroke="none"/><line x1="15.5" y1="4.5" x2="15.5" y2="14.5" stroke="currentColor" stroke-width="2.1"/><rect x="14.4" y="17" width="2.2" height="2.2" fill="currentColor" stroke="none"/>',
			},

			// 电磁轨道发射箭（发送）
			send: '<polygon points="3,4.5 21.5,12 3,19.5 6.8,12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="miter"/><line x1="6.8" y1="12" x2="14.5" y2="12" stroke="currentColor" stroke-width="1.6"/>',
			// 核控紧急中止八角闸
			stop: '<polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill="none" stroke="var(--red)" stroke-width="1.6"/><rect x="8.8" y="8.8" width="6.4" height="6.4" fill="var(--red)" stroke="none"/>',
			// 液压数据压缩钳（青钳+绿核）
			compact: '<polyline class="tno-jaw-l" points="3,7 8.5,12 3,17" fill="none" stroke="currentColor" stroke-width="1.8"/><polyline class="tno-jaw-r" points="21,7 15.5,12 21,17" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="10.6" y="6" width="2.8" height="12" fill="currentColor" stroke="none"/>',
			// 量子处理器芯片（模型）
			model: '<rect x="6.5" y="6.5" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9.8" y="9.8" width="4.4" height="4.4" fill="currentColor" stroke="none"/><line x1="9.5" y1="3" x2="9.5" y2="6.5" stroke="currentColor" stroke-width="1.4"/><line x1="14.5" y1="3" x2="14.5" y2="6.5" stroke="currentColor" stroke-width="1.4"/><line x1="9.5" y1="17.5" x2="9.5" y2="21" stroke="currentColor" stroke-width="1.4"/><line x1="14.5" y1="17.5" x2="14.5" y2="21" stroke="currentColor" stroke-width="1.4"/><line x1="3" y1="9.5" x2="6.5" y2="9.5" stroke="currentColor" stroke-width="1.4"/><line x1="3" y1="14.5" x2="6.5" y2="14.5" stroke="currentColor" stroke-width="1.4"/><line x1="17.5" y1="9.5" x2="21" y2="9.5" stroke="currentColor" stroke-width="1.4"/><line x1="17.5" y1="14.5" x2="21" y2="14.5" stroke="currentColor" stroke-width="1.4"/>',
			// 战术控制台终端
			terminal: '<polygon points="3,4 19,4 21,6 21,20 5,20 3,18" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="7,9.5 11,12.5 7,15.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12.5" y1="15.5" x2="17" y2="15.5" stroke="currentColor" stroke-width="1.6"/>',
			// 矢量刷新环
			refresh: '<polyline points="19,5 19,10 14,10" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="5,19 5,14 10,14" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18.8 10A7.2 7.2 0 0 0 6.2 7.6M5.2 14a7.2 7.2 0 0 0 12.6 2.4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
			// 轨道转向
			steer: '<polyline points="4,18 11,11 19,11" fill="none" stroke="currentColor" stroke-width="1.7"/><polyline points="15,7 19,11 15,15" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3" y="5" width="4" height="4" fill="var(--red)" stroke="none"/>',
			// 任务队列堆栈
			queue: '<rect x="3" y="5" width="18" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="10.4" width="14" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="15.8" width="10" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="17.5,14.5 21,17.4 17.5,20.3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
			ui: {
				planOff: '<rect x="3.5" y="4" width="17" height="16" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="7.5,12 10.5,15 16.5,9" fill="none" stroke="currentColor" stroke-width="1.8"/>',
				planOn: '<polygon points="12,3 20,7 20,17 12,21 4,17 4,7" fill="none" stroke="var(--red)" stroke-width="1.5"/><rect x="9" y="11" width="6" height="5" fill="var(--red)" stroke="none" opacity="0.85"/><path d="M10.2 11V9.3a1.8 1.8 0 0 1 3.6 0V11" fill="none" stroke="var(--red)" stroke-width="1.5"/>',
				// v2.3 过程展示框缩略图标：冷战叠层微缩档案卡（24×24 极简硬棱）
				// 过程块：方角步骤时间轴（竖轴 + 三个方节点 + 递减文本行），比原来的"文件夹"更贴语义
				process: '<line x1="5.4" y1="4.4" x2="5.4" y2="19.6" stroke="currentColor" stroke-width="1.5"/><rect class="tno-step" x="3.6" y="4.1" width="3.6" height="3.6" fill="currentColor" stroke="none"/><rect class="tno-step" x="4.1" y="10.2" width="2.6" height="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><rect class="tno-step" x="4.1" y="16.3" width="2.6" height="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="10.6" y1="5.9" x2="20.2" y2="5.9" stroke="currentColor" stroke-width="1.5"/><line x1="10.6" y1="11.5" x2="17.6" y2="11.5" stroke="currentColor" stroke-width="1.5"/><line x1="10.6" y1="17.6" x2="15.2" y2="17.6" stroke="currentColor" stroke-width="1.5"/>',
				// v2.3 工具执行三态标记（成功战术勾 / 失败核警叉 / 运行示波雷达扫描）
				toolOk: '<polyline points="4.5,12.5 9.5,17.5 19.5,6.5" fill="none" stroke="currentColor" stroke-width="2.1"/><polyline points="3.5,7 3.5,3.5 7,3.5" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.65"/><polyline points="17,20.5 20.5,20.5 20.5,17" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.65"/>',
				toolError: '<line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.1"/><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.1"/><polyline points="3.5,7 3.5,3.5 7,3.5" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.7"/><polyline points="17,20.5 20.5,20.5 20.5,17" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.7"/>',
				toolRunning: '<svg class="ic tno-run-radar" viewBox="0 0 18 18" width="15" height="15" aria-hidden="true"><circle cx="9" cy="9" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 2" opacity="0.7"/><line x1="9" y1="1.8" x2="9" y2="4.2" stroke="currentColor" stroke-width="1.2" opacity="0.65"/><line x1="9" y1="13.8" x2="9" y2="16.2" stroke="currentColor" stroke-width="1.2" opacity="0.65"/><g class="tno-radar-arm"><line x1="9" y1="9" x2="14.2" y2="4.8" stroke="currentColor" stroke-width="1.6"/><polygon points="9,9 14.5,5 15.2,9" fill="currentColor" stroke="none" opacity="0.28"/></g><circle cx="9" cy="9" r="1.6" fill="currentColor" stroke="none"/></svg>',
				themeEdit: '<polygon points="14.5,3.5 20.5,9.5 9.5,20.5 3.5,20.5 3.5,14.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="6" x2="18" y2="12" stroke="var(--red)" stroke-width="1.5"/>',
				themeAdd: '<rect x="3.5" y="3.5" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="12" y1="7.5" x2="12" y2="16.5" stroke="currentColor" stroke-width="1.8"/><line x1="7.5" y1="12" x2="16.5" y2="12" stroke="currentColor" stroke-width="1.8"/>',
				// v2.3 主题卡片划出删除槽位：硬棱销毁炉
				themeDelete: '<line x1="4" y1="6.5" x2="20" y2="6.5" stroke="currentColor" stroke-width="1.7"/><polyline points="9,6.5 9,4 15,4 15,6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><polygon points="6.2,6.5 7.4,20 16.6,20 17.8,6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="10" y1="10.2" x2="10.4" y2="16.4" stroke="currentColor" stroke-width="1.5"/><line x1="14" y1="10.2" x2="13.6" y2="16.4" stroke="currentColor" stroke-width="1.5"/>',
			},
		},
		animations: {
			// 0. 过程块图标：回合进行中三个步骤节点依次硬切点亮（CRT 扫描步进，不用缓动）
			processIconRunning: `
				[data-theme-plugin="${ID}"] .process-box.active .process-toggle {
					color: var(--accent);
				}
				[data-theme-plugin="${ID}"] .process-box.active .process-toggle .ic .tno-step {
					animation: tno-process-step 1.5s steps(1, end) infinite;
				}
				[data-theme-plugin="${ID}"] .process-box.active .process-toggle .ic .tno-step:nth-of-type(2) {
					animation-delay: 0.5s;
				}
				[data-theme-plugin="${ID}"] .process-box.active .process-toggle .ic .tno-step:nth-of-type(3) {
					animation-delay: 1s;
				}
				@keyframes tno-process-step {
					0%, 100% { opacity: 0.35; }
					33% { opacity: 1; }
				}
			`,
			// 1. 思考图标：神经突触脉冲流 + 节点级联点亮
			thinkingIcon: `
				details.thinking.streaming summary .tri {
					color: var(--accent);
					overflow: visible;
				}
				details.thinking.streaming summary .tri .tno-brain-l {
					transform-origin: 9px 10px;
					animation: tno-cortex-wave 2.4s cubic-bezier(0.4, 0, 0.2, 1) infinite;
				}
				details.thinking.streaming summary .tri .tno-trace {
					stroke-dasharray: 9 5;
					animation: tno-synapse-flow 1.35s linear infinite;
				}
				details.thinking.streaming summary .tri .tno-trace.t2 { animation-delay: 0.22s; }
				details.thinking.streaming summary .tri .tno-trace.t3 { animation-delay: 0.44s; }
				details.thinking.streaming summary .tri .tno-trace.t4 { animation-delay: 0.66s; }
				details.thinking.streaming summary .tri .tno-node {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-node-fire 1.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				details.thinking.streaming summary .tri .tno-node.n2 { animation-delay: 0.25s; }
				details.thinking.streaming summary .tri .tno-node.n3 { animation-delay: 0.50s; }
				details.thinking.streaming summary .tri .tno-node.n4 { animation-delay: 0.75s; }
				@keyframes tno-cortex-wave {
					0%, 100% { transform: scale(1); }
					50% { transform: scale(1.055); }
				}
				@keyframes tno-synapse-flow {
					from { stroke-dashoffset: 14; }
					to { stroke-dashoffset: 0; }
				}
				@keyframes tno-node-fire {
					0%, 100% { transform: scale(0.75); opacity: 0.5; }
					35% { transform: scale(1.42); opacity: 1; }
					65% { transform: scale(1.0); opacity: 0.85; }
				}
			`,
			// 2. 思考文字：TNO 荧光绿-青示波器光束扫频
			thinkingLabel: `
				details.thinking.streaming summary .tlabel {
					letter-spacing: 0.08em;
					background: linear-gradient(90deg, var(--accent) 0%, var(--pi-spark) 42%, #ecfffe 68%, var(--accent) 100%);
					background-size: 220% 100%;
					-webkit-background-clip: text;
					background-clip: text;
					color: transparent;
					animation: tno-telemetry-sweep 2.1s linear infinite;
				}
				@keyframes tno-telemetry-sweep {
					0% { background-position: 180% 0; }
					100% { background-position: -40% 0; }
				}
			`,
			// 3. 思考块展开/收起
			thinkingToggle: `
				details.thinking summary .tri {
					transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), color 0.2s ease;
				}
				details.thinking[open] summary .tri {
					transform: scale(1.08) translateX(1px);
					color: var(--accent);
				}
			`,
			// 4. 工具执行中：硬件级独立矢量编排
			toolIconRunning: `
				/* 运行中工具块：非对称 CRT 荧光管曲线——140ms 干脆通电亮起 + 2.6s 极克制左侧亮轨微呼吸 + 380ms 柔和余辉回落 */
				details.tool-exec {
					position: relative;
					isolation: isolate;
					transition: border-color 0.36s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.36s cubic-bezier(0.22, 1, 0.36, 1);
				}
				details.tool-exec > * {
					position: relative;
					z-index: 1;
				}
				details.tool-exec::before {
					content: "";
					position: absolute;
					inset: 0;
					pointer-events: none;
					z-index: 0;
					opacity: 0;
					background: linear-gradient(90deg, rgba(84, 220, 211, 0.24) 0%, rgba(84, 220, 211, 0.08) 48%, transparent 100%);
					transition: opacity 0.38s cubic-bezier(0.22, 1, 0.36, 1);
				}
				[data-theme="light"] details.tool-exec::before {
					background: linear-gradient(90deg, rgba(12, 109, 104, 0.17) 0%, rgba(12, 109, 104, 0.05) 48%, transparent 100%);
				}
				/* 左边"灯带"在所有状态都保持 2px：只换颜色和辉光，宽度变了文字会左右挪 */
				details.tool-exec.running {
					border: 1px solid rgba(84, 220, 211, 0.62);
					border-left: 2px solid var(--accent);
					box-shadow: inset 3px 0 12px -4px rgba(84, 220, 211, 0.42), 0 0 0 1px rgba(84, 220, 211, 0.14);
					transition: border-color 0.14s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.14s cubic-bezier(0.16, 1, 0.3, 1);
					animation: tno-rail-hum 2.6s ease-in-out infinite;
				}
				details.tool-exec.running::before {
					opacity: 1;
					transition: opacity 0.14s cubic-bezier(0.16, 1, 0.3, 1);
				}
				[data-theme="light"] details.tool-exec.running {
					border-color: rgba(12, 109, 104, 0.48);
					box-shadow: inset 3px 0 12px -4px rgba(12, 109, 104, 0.28), 0 0 0 1px rgba(12, 109, 104, 0.10);
					animation: none;
				}
				@keyframes tno-rail-hum {
					0%, 100% { box-shadow: inset 3px 0 11px -4px rgba(84, 220, 211, 0.36), 0 0 0 1px rgba(84, 220, 211, 0.12); }
					50% { box-shadow: inset 3px 0 18px -3px rgba(84, 220, 211, 0.58), 0 0 0 1px rgba(84, 220, 211, 0.22); }
				}
				details.tool-exec summary .tool-label,
				details.tool-exec summary .tool-args {
					transition: color 0.26s ease, opacity 0.26s ease;
				}
				/* 运行中只改颜色和辉光：加粗会让标签变宽、把右边的命令文本顶偏一格 */
				details.tool-exec.running summary .tool-label {
					color: var(--pi-spark);
					letter-spacing: 0.06em;
					text-shadow: 0 0 6px rgba(138, 255, 245, 0.45);
				}
				[data-theme="light"] details.tool-exec.running summary .tool-label,
				[data-theme="light"] details.tool-exec.running summary .ic {
					color: var(--accent-strong);
				}
				details.tool-exec.running summary .tool-args {
					color: var(--text);
					opacity: 0.96;
				}
				details.tool-exec.running summary .ic {
					color: var(--pi-spark);
					overflow: visible;
				}
				details.tool-exec.running summary .ic .tno-scanbar {
					animation: tno-laser-scan 1.5s cubic-bezier(0.45, 0, 0.55, 1) infinite;
				}
				details.tool-exec.running summary .ic .tno-sweep {
					transform-origin: 11px 11.5px;
					animation: tno-radar-sweep 1.8s linear infinite;
				}
				details.tool-exec.running summary .ic .tno-ping {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-radar-ping 1.8s ease-out infinite;
				}
				details.tool-exec.running summary .ic .tno-beam {
					stroke-dasharray: 16;
					animation: tno-etche-draw 1.4s ease-in-out infinite;
				}
				details.tool-exec.running summary .ic .tno-lock {
					transform-origin: 12px 12px;
					animation: tno-target-lock 1.3s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				details.tool-exec.running summary .ic .tno-cursor {
					transform-box: fill-box;
					transform-origin: left center;
					animation: tno-cmd-slide 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
				}
				details.tool-exec.running summary .ic .tno-rack {
					transform-box: fill-box;
					transform-origin: left center;
					animation: tno-bus-wave 1.2s ease-in-out infinite;
				}
				details.tool-exec.running summary .ic .tno-rack.r2 { animation-delay: 0.22s; }
				details.tool-exec.running summary .ic .tno-rack.r3 { animation-delay: 0.44s; }
				details.tool-exec.running summary .ic .tno-core-inner {
					transform-origin: 12px 12px;
					animation: tno-reactor-phase 2.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
				}
				@keyframes tno-laser-scan {
					0%, 100% { transform: translateY(-1px); opacity: 0.9; }
					50% { transform: translateY(7.5px); opacity: 1; }
				}
				@keyframes tno-radar-sweep {
					from { transform: rotate(0deg); }
					to { transform: rotate(360deg); }
				}
				@keyframes tno-radar-ping {
					0%, 15% { transform: scale(0.6); opacity: 0.25; }
					30% { transform: scale(1.65); opacity: 1; }
					100% { transform: scale(0.8); opacity: 0.25; }
				}
				@keyframes tno-etche-draw {
					0% { stroke-dashoffset: 16; }
					55% { stroke-dashoffset: 0; }
					100% { stroke-dashoffset: -16; }
				}
				@keyframes tno-target-lock {
					0%, 100% { transform: scale(1.06); }
					45% { transform: scale(0.88); }
					70% { transform: scale(0.94); }
				}
				@keyframes tno-cmd-slide {
					0%, 100% { transform: scaleX(0.35); }
					50% { transform: scaleX(1.15); }
				}
				@keyframes tno-bus-wave {
					0%, 100% { transform: scaleX(1); opacity: 0.45; }
					45% { transform: scaleX(2.4); opacity: 1; }
				}
				@keyframes tno-reactor-phase {
					0%, 100% { transform: scale(0.88) rotate(0deg); }
					50% { transform: scale(1.12) rotate(60deg); }
				}
			`,
			// 5. 工具完成/异常：TNO 绿/珊瑚红三色框锁止
			toolIconDone: `
				details.tool-exec.ok summary .ic {
					color: var(--muted);
					transition: color 0.2s ease;
				}
				details.tool-exec.ok .status.ok .ic {
					color: var(--green);
					animation: tno-lock-confirm 0.34s cubic-bezier(0.16, 1, 0.3, 1) 1;
				}
				details.tool-exec.error summary .ic {
					color: var(--red);
					animation: tno-error-recoil 0.36s cubic-bezier(0.36, 0.07, 0.19, 0.97) 1;
				}
				@keyframes tno-lock-confirm {
					0% { transform: scale(0.82); }
					60% { transform: scale(1.1); }
					100% { transform: scale(1); }
				}
				@keyframes tno-error-recoil {
					0%, 100% { transform: translateX(0); }
					25% { transform: translateX(-2.5px); }
					55% { transform: translateX(2.5px); }
					80% { transform: translateX(-1px); }
				}
			`,
			// 6. 工具运行点：同心声呐波
			toolPulse: `
				.status .pulse,
				.tm-item.running .st {
					position: relative;
					background: var(--accent);
					box-shadow: 0 0 0 0 var(--accent-soft);
					animation: tno-sonar-ring 1.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				.status.running .tno-run-radar {
					color: var(--accent);
					overflow: visible;
				}
				.status.running .tno-run-radar .tno-radar-arm {
					transform-origin: 9px 9px;
					animation: tno-radar-sweep 1.25s linear infinite;
				}
				@keyframes tno-sonar-ring {
					0% { box-shadow: 0 0 0 0 var(--accent-soft); transform: scale(0.95); }
					65% { box-shadow: 0 0 0 6px rgba(84, 220, 211, 0); transform: scale(1.05); }
					100% { box-shadow: 0 0 0 0 rgba(84, 220, 211, 0); transform: scale(0.95); }
				}
				@keyframes tno-radar-sweep {
					from { transform: rotate(0deg); }
					to { transform: rotate(360deg); }
				}
			`,
			// 7. 思考强度切换 + Lv.6 一级战备超频特效
			effortTransition: `
				.effort > svg {
					transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
					transform: translateY(5px) scale(0.9);
					overflow: visible;
				}
				.effort > svg.on {
					transform: translateY(0) scale(1);
				}
				.effort > svg.on .tno-ov-bolt {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-overdrive-bolt 1.35s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				.effort > svg.on .tno-ov-top {
					animation: tno-overdrive-top 1.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				.effort > svg.on .tno-ov-bot {
					animation: tno-overdrive-bot 1.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				.effort > svg.on .tno-ov-brk {
					transform-origin: 12px 12px;
					animation: tno-overdrive-brk 1.8s ease-in-out infinite;
				}
				@keyframes tno-overdrive-bolt {
					0%, 100% { transform: scale(0.92); opacity: 0.88; }
					40% { transform: scale(1.16); opacity: 1; }
				}
				@keyframes tno-overdrive-top {
					0% { transform: translateY(0.8px); opacity: 0.35; }
					50% { transform: translateY(-1.4px); opacity: 1; }
					100% { transform: translateY(0.8px); opacity: 0.35; }
				}
				@keyframes tno-overdrive-bot {
					0% { transform: translateY(-0.8px); opacity: 0.35; }
					50% { transform: translateY(1.4px); opacity: 1; }
					100% { transform: translateY(-0.8px); opacity: 0.35; }
				}
				@keyframes tno-overdrive-brk {
					0%, 100% { transform: scale(1); opacity: 0.72; }
					50% { transform: scale(1.06); opacity: 1; }
				}
			`,
			// 8. 权限三态切换
			permTransition: `
				.perm-ic > svg {
					transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
					transform: translateY(-4px) scale(0.86);
				}
				.perm-ic > svg.on {
					transform: translateY(0) scale(1);
				}
			`,
			// 9. 压缩上下文：液压夹钳
			compactBusy: `
				#btn-compact.busy svg .tno-jaw-l {
					animation: tno-compress-l 0.9s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				#btn-compact.busy svg .tno-jaw-r {
					animation: tno-compress-r 0.9s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				@keyframes tno-compress-l {
					0%, 100% { transform: translateX(0); }
					50% { transform: translateX(2.4px); }
				}
				@keyframes tno-compress-r {
					0%, 100% { transform: translateX(0); }
					50% { transform: translateX(-2.4px); }
				}
			`,
			// 10. 发送就绪
			sendReady: `
				#btn-send.ready svg {
					transform: translateX(1.5px);
					transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
				}
			`,
			// 11-15. 保留：冷战编程四形态 π 核心 + 重型开关点击锁止
			fabIdle: `
				#chat-fab.st-idle svg .tno-pi-cur {
					animation: tno-idle-cursor 1.4s steps(1) infinite;
				}
				#chat-fab.st-idle svg .tno-pi-x { opacity: 0.28; }
				@keyframes tno-idle-cursor {
					0%, 54% { opacity: 0.9; }
					55%, 100% { opacity: 0.14; }
				}
			`,
			fabThinking: `
				#chat-fab.st-thinking svg .tno-pi-scan {
					animation: tno-pi-drum-scan 1.45s cubic-bezier(0.45, 0, 0.55, 1) infinite;
				}
				#chat-fab.st-thinking svg .tno-pi-bit {
					animation: tno-pi-reg-shift 0.9s steps(1) infinite;
				}
				#chat-fab.st-thinking svg .tno-pi-bit.b2 { animation-delay: 0.3s; }
				#chat-fab.st-thinking svg .tno-pi-bit.b3 { animation-delay: 0.6s; }
				#chat-fab.st-thinking svg .tno-pi-code-l {
					animation: tno-code-clamp-l 1.45s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				#chat-fab.st-thinking svg .tno-pi-code-r {
					animation: tno-code-clamp-r 1.45s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				@keyframes tno-pi-drum-scan {
					0% { transform: translateY(0); opacity: 0.95; }
					50% { transform: translateY(23px); opacity: 1; }
					100% { transform: translateY(0); opacity: 0.95; }
				}
				@keyframes tno-pi-reg-shift {
					0%, 40% { opacity: 1; }
					41%, 100% { opacity: 0.18; }
				}
				@keyframes tno-code-clamp-l {
					0%, 100% { transform: translateX(0); opacity: 0.55; }
					50% { transform: translateX(2.4px); opacity: 1; }
				}
				@keyframes tno-code-clamp-r {
					0%, 100% { transform: translateX(0); opacity: 0.55; }
					50% { transform: translateX(-2.4px); opacity: 1; }
				}
			`,
			fabTool: `
				#chat-fab.st-tool svg .tno-pi-brk {
					transform-origin: 24px 24px;
					animation: tno-pi-turret-lock 1.2s cubic-bezier(0.16, 1, 0.3, 1) infinite;
				}
				#chat-fab.st-tool svg .tno-pi-x {
					transform-origin: 24px 25px;
					opacity: 1;
					animation: tno-pi-ratchet 1.2s steps(4) infinite;
				}
				#chat-fab.st-tool svg .tno-pi-code-l {
					animation: tno-pipe-out-l 0.6s steps(2) infinite;
				}
				#chat-fab.st-tool svg .tno-pi-code-r {
					animation: tno-pipe-out-r 0.6s steps(2) infinite;
				}
				@keyframes tno-pi-turret-lock {
					0%, 100% { transform: scale(1.03); }
					35% { transform: scale(0.90); }
					65% { transform: scale(0.93); }
				}
				@keyframes tno-pi-ratchet {
					from { transform: rotate(0deg); }
					to { transform: rotate(360deg); }
				}
				@keyframes tno-pipe-out-l {
					0% { transform: translateX(0); opacity: 0.45; }
					100% { transform: translateX(-2px); opacity: 1; }
				}
				@keyframes tno-pipe-out-r {
					0% { transform: translateX(0); opacity: 0.45; }
					100% { transform: translateX(2px); opacity: 1; }
				}
			`,
			fabWaiting: `
				#chat-fab.st-waiting svg .tno-pi-cur {
					animation: tno-pi-teletype 1.1s steps(4) infinite;
				}
				#chat-fab.st-waiting svg .tno-pi-bit {
					animation: tno-pi-reg-shift 0.6s steps(1) infinite;
				}
				#chat-fab.st-waiting svg .tno-pi-bit.b2 { animation-delay: 0.2s; }
				#chat-fab.st-waiting svg .tno-pi-bit.b3 { animation-delay: 0.4s; }
				@keyframes tno-pi-teletype {
					0% { transform: translateX(0); opacity: 1; }
					100% { transform: translateX(16px); opacity: 1; }
				}
			`,
			fabGenerating: `
				#chat-fab.st-generating svg .tno-pi-cur {
					animation: tno-pi-teletype 0.78s steps(4) infinite;
				}
				#chat-fab.st-generating svg .tno-pi-bit {
					animation: tno-pi-reg-shift 0.48s steps(1) infinite;
				}
				#chat-fab.st-generating svg .tno-pi-bit.b2 { animation-delay: 0.16s; }
				#chat-fab.st-generating svg .tno-pi-bit.b3 { animation-delay: 0.32s; }
				@keyframes tno-pi-teletype {
					0% { transform: translateX(0); opacity: 1; }
					100% { transform: translateX(16px); opacity: 1; }
				}
			`,
			fabClick: `
				#chat-fab.pi-tap svg .tno-pi-brk {
					transform-origin: 24px 24px;
					animation: tno-pi-lockon 0.36s cubic-bezier(0.16, 1, 0.3, 1) 1;
				}
				@keyframes tno-pi-lockon {
					0% { transform: scale(1.12); }
					45% { transform: scale(0.86); }
					100% { transform: scale(1); }
				}
			`,
		},
		// v2.3 思考强度小组件：袖珍「突触星网芯片」调节盘（星网随档位连续生长）
		widgets: {
			thinkSelector: { type: "custom", render: renderSynapse },
		},
		css: `
			[data-theme-plugin="${ID}"] body {
				font-variant-numeric: tabular-nums;
				letter-spacing: 0.015em;
			}
			/* 聊天画布只留实色底：星轨/函数壁纸交给 .theme-backdrop 图层，避免和槽位抢绘制 */
			[data-theme-plugin="${ID}"] #screen-chat { background-color: var(--surface-0); }
			/* 厚重暗钢铸铁机箱顶栏（TNO 标志性炭灰金属壳 + 内凹绿/青 CRT 屏幕） */
			[data-theme-plugin="${ID}"] .topbar.chat-top {
				background: linear-gradient(180deg, var(--surface-3) 0%, var(--surface-2) 100%);
				border-bottom: 2px solid #0b0e10;
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 1px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .chat-title {
				font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, "PingFang SC", monospace;
				color: var(--text);
				letter-spacing: 0.06em;
				text-transform: uppercase;
			}
			/* 权限三格：主色薄玻璃，和弹层同一套质感 */
			[data-theme-plugin="${ID}"] .perm-option {
				background:
					linear-gradient(180deg, rgba(84, 220, 211, 0.12) 0%, rgba(84, 220, 211, 0.02) 72%),
					rgba(6, 15, 18, 0.38);
				border-color: rgba(84, 220, 211, 0.22);
				box-shadow: inset 0 1px 0 rgba(84, 220, 211, 0.18), 0 2px 10px rgba(0, 0, 0, 0.28);
			}
			[data-theme-plugin="${ID}"] .perm-option[aria-pressed="true"] {
				background:
					linear-gradient(180deg, rgba(84, 220, 211, 0.22) 0%, rgba(84, 220, 211, 0.06) 76%),
					var(--accent-bg);
				border-color: var(--accent);
				color: var(--accent);
				box-shadow: inset 0 0 14px rgba(84, 220, 211, 0.22), 0 0 0 1px rgba(84, 220, 211, 0.35);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .perm-option {
				background:
					linear-gradient(180deg, rgba(12, 109, 104, 0.10) 0%, rgba(12, 109, 104, 0.02) 72%),
					rgba(236, 230, 214, 0.55);
				border-color: rgba(12, 109, 104, 0.22);
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 2px 8px rgba(15, 23, 42, 0.10);
			}
			[data-theme-plugin="${ID}"] .ctx-bar {
				height: 8px;
				border-radius: 999px;
				border: 1px solid var(--accent);
				background: var(--surface-0);
				padding: 1px;
			}
			[data-theme-plugin="${ID}"] .ctx-fill {
				border-radius: inherit;
				background: repeating-linear-gradient(
					-55deg,
					var(--accent) 0px,
					var(--accent) 4px,
					var(--surface-0) 4px,
					var(--surface-0) 6px
				);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-bar { border-color: var(--yellow); }
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-fill {
				background: repeating-linear-gradient(-55deg, var(--yellow) 0px, var(--yellow) 4px, var(--surface-0) 4px, var(--surface-0) 6px);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-bar { border-color: var(--red); }
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-fill {
				background: repeating-linear-gradient(-55deg, var(--red) 0px, var(--red) 4px, var(--surface-0) 4px, var(--surface-0) 6px);
			}
			[data-theme-plugin="${ID}"] .ctx-label {
				color: var(--muted);
				font-weight: 700;
				letter-spacing: 0.04em;
			}
			/* 用户指令条：TNO 暗钢双层细框 + 左侧荧光青主轨 */
			[data-theme-plugin="${ID}"] .msg-user {
				background: var(--user-bg);
				border: 1px solid var(--accent);
				border-left: 3px solid var(--accent);
				box-shadow: inset 0 0 0 1px rgba(4, 11, 13, 0.85);
			}
			/* 助手引用块：TNO 珊瑚红/琥珀警示档案盒 */
			[data-theme-plugin="${ID}"] .md blockquote {
				border: 1px solid var(--border);
				border-left: 3px solid var(--yellow);
				background: var(--surface-1);
			}
			[data-theme-plugin="${ID}"] .md :not(pre) > code {
				border: 1px solid var(--border);
				color: var(--accent);
				background: var(--code-bg);
				padding: 0 4px;
			}
			/* 代码块：暗钢 TNO 铭牌标题条（保留青色左轨，去掉刺眼通栏亮条）+ 干净无框代码区 */
			[data-theme-plugin="${ID}"] .codeblock {
				border: 1px solid var(--border);
				background: var(--code-bg);
			}
			[data-theme-plugin="${ID}"] .codeblock-head {
				background: var(--surface-2);
				color: var(--text);
				border-bottom: 1px solid var(--border);
				border-left: 3px solid var(--accent);
				font-family: ui-monospace, Menlo, monospace;
				font-weight: 700;
				letter-spacing: 0.07em;
				text-transform: uppercase;
			}
			[data-theme-plugin="${ID}"] .codeblock pre code {
				border: 0;
				background: transparent;
				padding: 0;
				color: var(--text);
			}
			/* 思考块 & 工具行：已完成回落静默暗青玻璃，运行中由 toolIconRunning 通电浮起 */
			[data-theme-plugin="${ID}"] details.thinking summary .tlabel,
			[data-theme-plugin="${ID}"] .tool-label {
				letter-spacing: 0.06em;
				color: var(--accent);
			}
			[data-theme-plugin="${ID}"] details.tool-exec {
				border: 1px solid var(--border);
				border-left: 2px solid var(--border);
				background: var(--surface-1);
				/* 行与行之间留白；margin 加在行内而不是 .node-slot 上，
				   否则滚筒按 rect 求和算高度时会漏掉这段间距，最后一行被裁掉 */
				margin-block: var(--sp-1);
			}
			[data-theme-plugin="${ID}"] details.tool-exec > summary {
				padding-inline: var(--sp-2);
			}
			[data-theme-plugin="${ID}"] details.tool-exec.ok {
				border-color: rgba(42, 93, 96, 0.55);
			}
			[data-theme-plugin="${ID}"] details.tool-exec.ok .tool-label { color: var(--text); opacity: 0.85; }
			[data-theme-plugin="${ID}"] details.tool-exec.error { border-left: 2px solid var(--red); }
			[data-theme-plugin="${ID}"] details.tool-exec.error .tool-label { color: var(--red); }
			[data-theme-plugin="${ID}"] details.thinking .thinking-body,
			[data-theme-plugin="${ID}"] .tool-body {
				border-left: 2px solid var(--accent);
			}
			/* 底部核控台：厚重暗钢铸铁面板 + 内凹 CRT 输入框 */
			[data-theme-plugin="${ID}"] .composer {
				background: linear-gradient(180deg, var(--surface-3) 0%, var(--surface-2) 100%);
				border-top: 2px solid #0b0e10;
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea {
				border: 1px solid var(--border);
				background: var(--surface-0);
				box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.6);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea:focus {
				border-color: var(--accent);
			}
			/* 输入区弹层：和顶栏/输入区一样的毛玻璃，去掉厚重外壳与内屏描边 */
			[data-theme-plugin="${ID}"] .ct-pop {
				background: var(--surface-2);
				background: var(--glass-bg);
				backdrop-filter: var(--glass-filter);
				-webkit-backdrop-filter: var(--glass-filter);
				border: 1px solid rgba(84, 220, 211, 0.16);
				outline: 0;
				box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
			}
			/* 目录型面板底色更实一档，背后聊天只留很淡的影子 */
			[data-theme-plugin="${ID}"] .ct-pop-model,
			[data-theme-plugin="${ID}"] .ct-pop-perm {
				background: var(--surface-2);
				background: var(--glass-bg-firm);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .ct-pop {
				border-color: rgba(12, 109, 104, 0.18);
				box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
			}
			/* 其它浮层保持原来的暗钢外壳 */
			[data-theme-plugin="${ID}"] .pending-dialog,
			[data-theme-plugin="${ID}"] .menu-panel {
				background: var(--surface-2);
				border: 2px solid var(--surface-3);
				outline: 1px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .menu-handle {
				width: 52px;
				height: 3px;
				background: var(--accent);
			}
			[data-theme-plugin="${ID}"] .tsl-track {
				border: 1px solid var(--border);
				background: var(--surface-0);
			}
			[data-theme-plugin="${ID}"] .tsl-thumb {
				border-radius: 0;
				width: 12px;
				height: 18px;
				background: var(--accent);
				border: 1px solid var(--surface-0);
			}
			/* v2.3 过程展示框（严守零位移/裸板块原则：仅美化切换行与左竖线） */
			[data-theme-plugin="${ID}"] .process-toggle {
				font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
				letter-spacing: 0.06em;
			}
			[data-theme-plugin="${ID}"] .process-box.expanded .process-window {
				border-left-color: var(--accent);
				box-shadow: inset 2px 0 6px -2px var(--accent-soft);
			}
			/* v2.3 单点吸顶头 #sticky-head：暗钢 CRT 截断条 */
			[data-theme-plugin="${ID}"] #sticky-head {
				background: var(--surface-1);
				border-bottom: 1px solid var(--accent);
				box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
			}
			/* 排队面板：暗钢条 + 荧光青徽章（.q-head / .q-body / .q-item-*） */
			[data-theme-plugin="${ID}"] .q-head {
				background: var(--surface-2);
				border: 1px solid var(--border);
				font-family: ui-monospace, "SF Mono", Menlo, monospace;
				letter-spacing: 0.03em;
			}
			[data-theme-plugin="${ID}"] .queue-dock.open .q-head {
				border-color: var(--accent);
			}
			[data-theme-plugin="${ID}"] .q-badge {
				border-radius: 0;
			}
			[data-theme-plugin="${ID}"] .q-mark {
				border-radius: 0;
				border: 1px solid currentColor;
			}
			[data-theme-plugin="${ID}"] .q-inner {
				border-left-color: var(--border);
			}
			[data-theme-plugin="${ID}"] .queue-dock.open .q-inner {
				border-left-color: var(--accent);
				box-shadow: inset 2px 0 6px -2px var(--accent-soft);
			}
			[data-theme-plugin="${ID}"] .q-full {
				color: var(--text);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .q-head {
				background: var(--surface-1);
			}
			/* v2.3 计划卡（裸板块 + 荧光青左轨）与后台终端弹层 */
			[data-theme-plugin="${ID}"] details.plan-card[open] .plan-body {
				border-left: 2px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .term-modal-box,
			[data-theme-plugin="${ID}"] .term-modal .modal-card {
				background: var(--surface-1);
				border: 1px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .term-output {
				background: var(--code-bg);
				font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
			}
			/* v2.3 长输出展开按钮（无底色无边框，仅高亮文字） */
			[data-theme-plugin="${ID}"] .expand-btn {
				font-family: ui-monospace, Menlo, monospace;
				letter-spacing: 0.04em;
			}
			[data-theme-plugin="${ID}"] .expand-btn:active {
				color: var(--accent);
			}
			@media (hover: hover) {
				[data-theme-plugin="${ID}"] .expand-btn:hover,
				[data-theme-plugin="${ID}"] .process-toggle:hover {
					color: var(--accent);
				}
				[data-theme-plugin="${ID}"] .tool-row:hover,
				[data-theme-plugin="${ID}"] details.thinking summary:hover {
					border-color: var(--border-hover);
				}
			}
			/* === 6 维现代感调校覆写（6px / glass / modern / dots / glow）=== */
			[data-theme-plugin="${ID}"] .msg-user {
				background: linear-gradient(135deg, rgba(84, 220, 211, 0.13) 0%, rgba(10, 28, 32, 0.88) 70%);
				border: 1px solid rgba(84, 220, 211, 0.16);
				border-left: 2px solid var(--accent);
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 4px 16px rgba(0, 0, 0, 0.22);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .msg-user {
				background: linear-gradient(135deg, rgba(12, 109, 104, 0.11) 0%, rgba(223, 215, 195, 0.92) 75%);
				border: 1px solid rgba(12, 109, 104, 0.18);
				border-left: 2px solid var(--accent);
				box-shadow: none;
			}
			[data-theme-plugin="${ID}"] .codeblock {
				border: 0;
				border-bottom: 1px solid rgba(84, 220, 211, 0.11);
				background: transparent;
				backdrop-filter: none;
				-webkit-backdrop-filter: none;
				box-shadow: none;
			}
			[data-theme-plugin="${ID}"] .codeblock-head {
				background: rgba(84, 220, 211, 0.075);
				color: var(--muted);
				border-bottom: 1px solid rgba(84, 220, 211, 0.24);
				border-left: 0;
				font-weight: 700;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .codeblock {
				border: 0;
				border-bottom: 1px solid rgba(12, 109, 104, 0.16);
				background: transparent;
				box-shadow: none;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .codeblock-head {
				background: rgba(12, 109, 104, 0.075);
				color: var(--muted);
				border-bottom: 1px solid rgba(12, 109, 104, 0.24);
			}
			[data-theme-plugin="${ID}"] .md :not(pre) > code {
				border: 0;
				background: rgba(84, 220, 211, 0.11);
				color: var(--pi-spark);
				padding: 1px 5px;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .md :not(pre) > code {
				background: rgba(12, 109, 104, 0.11);
				color: var(--accent-strong);
			}
			[data-theme-plugin="${ID}"] .md table { border: 0; }
			[data-theme-plugin="${ID}"] .md th,
			[data-theme-plugin="${ID}"] .md td {
				border: 0;
				border-bottom: 1px solid rgba(84, 220, 211, 0.11);
			}
			[data-theme-plugin="${ID}"] .md thead th {
				border-bottom: 1px solid rgba(84, 220, 211, 0.24);
				background: rgba(84, 220, 211, 0.075);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .md th,
			[data-theme-plugin="${ID}"][data-theme="light"] .md td {
				border-bottom-color: rgba(12, 109, 104, 0.16);
			}
			/* 已完成工具行：半透明玻璃底 + 更淡的青边，运行态仍由 toolIconRunning 强调 */
			[data-theme-plugin="${ID}"] details.tool-exec.ok {
				background: rgba(8, 20, 23, 0.45);
				border-color: rgba(84, 220, 211, 0.10);
				border-left: 2px solid rgba(84, 220, 211, 0.24);
			}
			/* 顶栏与输入区：毛玻璃 + 极细青边 */
			[data-theme-plugin="${ID}"] .topbar.chat-top {
				background: rgba(6, 15, 18, 0.76);
				backdrop-filter: blur(14px);
				-webkit-backdrop-filter: blur(14px);
				border-bottom: 1px solid rgba(84, 220, 211, 0.14);
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
			}
			[data-theme-plugin="${ID}"] .composer {
				background: rgba(6, 15, 18, 0.84);
				backdrop-filter: blur(14px);
				-webkit-backdrop-filter: blur(14px);
				border-top: 1px solid rgba(84, 220, 211, 0.15);
				box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
			}
			/* 触屏设备：常驻玻璃全部关掉，靠不透明度保住层次 —— 背后每一帧变化都要
			   重新采样模糊，手机 GPU 上就是频闪（流式输出、抽屉、弹层展开都触发） */
			@media (hover: none) and (pointer: coarse) {
				[data-theme-plugin="${ID}"] .topbar.chat-top,
				[data-theme-plugin="${ID}"] .composer {
					backdrop-filter: none;
					-webkit-backdrop-filter: none;
				}
				[data-theme-plugin="${ID}"] .topbar.chat-top { background: rgba(6, 15, 18, 0.9); }
				[data-theme-plugin="${ID}"] .composer { background: rgba(6, 15, 18, 0.92); }
				[data-theme-plugin="${ID}"][data-theme="light"] .topbar.chat-top,
				[data-theme-plugin="${ID}"][data-theme="light"] .composer { background: rgba(236, 230, 214, 0.92); }
			}
			[data-theme-plugin="${ID}"] .composer-main textarea {
				border: 1px solid rgba(84, 220, 211, 0.16);
				background: rgba(4, 11, 13, 0.72);
				box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.35);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea:focus {
				border-color: rgba(84, 220, 211, 0.65);
				box-shadow: 0 0 0 2px rgba(84, 220, 211, 0.14);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .topbar.chat-top,
			[data-theme-plugin="${ID}"][data-theme="light"] .composer {
				background: rgba(236, 230, 214, 0.85);
				border-color: rgba(12, 109, 104, 0.18);
				box-shadow: none;
			}
			/* ===== 聊天壁纸：单套矢量 · 暗色深空星轨 / 亮色数学函数 =====
			   同一套内联 SVG 只写一次，当 mask-image 用：暗色铺冷青→暖白星光渐层，
			   读起来是星轨；亮色不换图，只把填充改成深青墨水并给底层加 invert+hue-rotate，
			   同一批曲线立刻变成档案纸上的函数图。位移量由 useBackdropParallax 写进 --bg-px-*。 */
			/* 压层靠 DOM 顺序（槽位在内容之前），这里只负责激活，不要写 z-index */
			[data-theme-plugin="${ID}"] .theme-backdrop { display: block; }
			/* 底层：深空星云光晕 + 边缘天球弧线与四角星座（正文区留白），亮色只反色不重画 */
			[data-theme-plugin="${ID}"] .theme-bg-base {
				inset: -48px 0;
				transform: translate3d(0, var(--bg-px-base, 0px), 0);
								background-image:
					radial-gradient(ellipse 62% 46% at 18% 12%, rgba(32, 118, 146, 0.22) 0%, transparent 70%),
					radial-gradient(ellipse 48% 38% at 82% 26%, rgba(84, 220, 211, 0.12) 0%, transparent 72%),
					radial-gradient(ellipse 72% 55% at 50% 98%, rgba(28, 66, 128, 0.20) 0%, transparent 74%),
					url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='800' viewBox='0 0 1200 800'%3E%3Cg fill='none' stroke='%2354dcd3'%3E%3Cpath d='M-60 132 C 250 44, 640 22, 1260 92' stroke-width='1.1' stroke-opacity='0.15'/%3E%3Cpath d='M-60 74 C 280 -6, 660 -22, 1260 40' stroke-width='0.8' stroke-opacity='0.09'/%3E%3Cpath d='M-60 706 C 250 648, 640 634, 1260 690' stroke-width='1.05' stroke-opacity='0.13'/%3E%3Cpath d='M152 -60 C 300 210, 330 470, 250 860' stroke-width='0.9' stroke-opacity='0.11'/%3E%3Cpath d='M1046 -60 C 962 250, 998 486, 1128 860' stroke-width='0.9' stroke-opacity='0.11'/%3E%3C/g%3E%3Cg fill='none' stroke='%23d8fbf8' stroke-width='0.8'%3E%3Cpath d='M64 96 L136 58 L204 104 L158 172 L78 156 Z' stroke-opacity='0.13'/%3E%3Cpath d='M998 74 L1062 112 L1136 80 L1112 152 L1030 154 Z' stroke-opacity='0.12'/%3E%3Cpath d='M86 640 L152 602 L216 650 L170 716 L94 700 Z' stroke-opacity='0.11'/%3E%3Cpath d='M990 646 L1054 610 L1128 654 L1082 722 L1006 706 Z' stroke-opacity='0.12'/%3E%3C/g%3E%3Cg fill='%23f6d598'%3E%3Ccircle cx='136' cy='58' r='1.5' fill-opacity='0.50'/%3E%3Ccircle cx='204' cy='104' r='1.1' fill-opacity='0.40'/%3E%3Ccircle cx='1062' cy='112' r='1.4' fill-opacity='0.45'/%3E%3Ccircle cx='1136' cy='80' r='1.0' fill-opacity='0.38'/%3E%3Ccircle cx='152' cy='602' r='1.3' fill-opacity='0.42'/%3E%3Ccircle cx='1054' cy='610' r='1.4' fill-opacity='0.44'/%3E%3C/g%3E%3C/svg%3E");
				background-repeat: no-repeat;
				background-size: 100% 100%, 100% 100%, 100% 100%, cover;
				background-position: center;
			}
			/* 远景：正弦曲线 + 虚线二次波 + 极淡坐标轴 + 函数点，560 平铺 */
			[data-theme-plugin="${ID}"] .theme-bg-far {
				top: 0; left: 0; right: 0; bottom: -560px;
				transform: translate3d(0, var(--bg-px-far, 0px), 0);
				background: linear-gradient(135deg, #d8fbf8 0%, #7cece4 48%, #f6d598 100%);
				opacity: 0.85;
				-webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='560' height='560' viewBox='0 0 560 560'%3E%3Cg fill='none' stroke='%23fff'%3E%3Cpath d='M0 140 C 90 48, 185 48, 280 140 S 470 232, 560 140' stroke-width='0.85' stroke-opacity='0.24'/%3E%3Cpath d='M0 410 C 110 350, 210 475, 320 405 S 465 340, 560 410' stroke-width='0.75' stroke-opacity='0.18' stroke-dasharray='4 7'/%3E%3Cpath d='M280 0 V560 M0 280 H560' stroke-width='0.6' stroke-opacity='0.09' stroke-dasharray='2 10'/%3E%3Cpath d='M138 72 L280 140 L422 208' stroke-width='0.7' stroke-opacity='0.14'/%3E%3C/g%3E%3Cg fill='%23fff'%3E%3Ccircle cx='34' cy='42' r='0.85' fill-opacity='0.55'/%3E%3Ccircle cx='138' cy='72' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='280' cy='140' r='1.2' fill-opacity='0.72'/%3E%3Ccircle cx='422' cy='208' r='1.3' fill-opacity='0.80'/%3E%3Ccircle cx='520' cy='84' r='0.8' fill-opacity='0.48'/%3E%3Ccircle cx='78' cy='218' r='0.9' fill-opacity='0.52'/%3E%3Ccircle cx='196' cy='256' r='0.75' fill-opacity='0.42'/%3E%3Ccircle cx='366' cy='294' r='1.05' fill-opacity='0.62'/%3E%3Ccircle cx='492' cy='248' r='0.85' fill-opacity='0.50'/%3E%3Ccircle cx='112' cy='382' r='1.25' fill-opacity='0.76'/%3E%3Ccircle cx='248' cy='434' r='0.95' fill-opacity='0.58'/%3E%3Ccircle cx='320' cy='405' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='468' cy='372' r='1.1' fill-opacity='0.68'/%3E%3Ccircle cx='64' cy='506' r='0.8' fill-opacity='0.46'/%3E%3Ccircle cx='216' cy='524' r='0.9' fill-opacity='0.54'/%3E%3Ccircle cx='408' cy='512' r='1.0' fill-opacity='0.60'/%3E%3C/g%3E%3C/svg%3E");
				mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='560' height='560' viewBox='0 0 560 560'%3E%3Cg fill='none' stroke='%23fff'%3E%3Cpath d='M0 140 C 90 48, 185 48, 280 140 S 470 232, 560 140' stroke-width='0.85' stroke-opacity='0.24'/%3E%3Cpath d='M0 410 C 110 350, 210 475, 320 405 S 465 340, 560 410' stroke-width='0.75' stroke-opacity='0.18' stroke-dasharray='4 7'/%3E%3Cpath d='M280 0 V560 M0 280 H560' stroke-width='0.6' stroke-opacity='0.09' stroke-dasharray='2 10'/%3E%3Cpath d='M138 72 L280 140 L422 208' stroke-width='0.7' stroke-opacity='0.14'/%3E%3C/g%3E%3Cg fill='%23fff'%3E%3Ccircle cx='34' cy='42' r='0.85' fill-opacity='0.55'/%3E%3Ccircle cx='138' cy='72' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='280' cy='140' r='1.2' fill-opacity='0.72'/%3E%3Ccircle cx='422' cy='208' r='1.3' fill-opacity='0.80'/%3E%3Ccircle cx='520' cy='84' r='0.8' fill-opacity='0.48'/%3E%3Ccircle cx='78' cy='218' r='0.9' fill-opacity='0.52'/%3E%3Ccircle cx='196' cy='256' r='0.75' fill-opacity='0.42'/%3E%3Ccircle cx='366' cy='294' r='1.05' fill-opacity='0.62'/%3E%3Ccircle cx='492' cy='248' r='0.85' fill-opacity='0.50'/%3E%3Ccircle cx='112' cy='382' r='1.25' fill-opacity='0.76'/%3E%3Ccircle cx='248' cy='434' r='0.95' fill-opacity='0.58'/%3E%3Ccircle cx='320' cy='405' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='468' cy='372' r='1.1' fill-opacity='0.68'/%3E%3Ccircle cx='64' cy='506' r='0.8' fill-opacity='0.46'/%3E%3Ccircle cx='216' cy='524' r='0.9' fill-opacity='0.54'/%3E%3Ccircle cx='408' cy='512' r='1.0' fill-opacity='0.60'/%3E%3C/g%3E%3C/svg%3E");
				-webkit-mask-size: 560px 560px; mask-size: 560px 560px;
				-webkit-mask-repeat: repeat; mask-repeat: repeat;

			}
			/* 近景：平滑二次弧 + 带 + 十字星芒的极值点，680 平铺 */
			[data-theme-plugin="${ID}"] .theme-bg-near {
				top: 0; left: 0; right: 0; bottom: -680px;
				transform: translate3d(0, var(--bg-px-near, 0px), 0);
								background: radial-gradient(circle at 28% 32%, #8ef5ee 0%, #ecfcfb 46%, #ffd89b 100%);
				opacity: 0.88;
				-webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='680' height='680' viewBox='0 0 680 680'%3E%3Cg fill='none' stroke='%23fff'%3E%3Cpath d='M 44 260 Q 170 90, 340 210 T 636 160' stroke-width='0.85' stroke-opacity='0.22'/%3E%3Cpath d='M 96 540 Q 260 440, 420 520 T 620 460' stroke-width='0.75' stroke-opacity='0.16' stroke-dasharray='3 8'/%3E%3Cpath d='M486 102v20M476 112h20' stroke-width='0.75' stroke-opacity='0.52'/%3E%3Cpath d='M148 248v16M140 256h16' stroke-width='0.7' stroke-opacity='0.46'/%3E%3Cpath d='M252 489v18M243 498h18' stroke-width='0.7' stroke-opacity='0.48'/%3E%3C/g%3E%3Cg fill='%23fff'%3E%3Ccircle cx='96' cy='84' r='1.4' fill-opacity='0.84'/%3E%3Ccircle cx='284' cy='56' r='1.15' fill-opacity='0.70'/%3E%3Ccircle cx='486' cy='112' r='1.7' fill-opacity='0.94'/%3E%3Ccircle cx='612' cy='198' r='1.25' fill-opacity='0.74'/%3E%3Ccircle cx='148' cy='256' r='1.55' fill-opacity='0.88'/%3E%3Ccircle cx='340' cy='210' r='1.4' fill-opacity='0.84'/%3E%3Ccircle cx='544' cy='346' r='1.3' fill-opacity='0.78'/%3E%3Ccircle cx='78' cy='442' r='1.2' fill-opacity='0.72'/%3E%3Ccircle cx='252' cy='498' r='1.65' fill-opacity='0.92'/%3E%3Ccircle cx='420' cy='520' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='604' cy='592' r='1.45' fill-opacity='0.84'/%3E%3Ccircle cx='178' cy='626' r='1.1' fill-opacity='0.64'/%3E%3C/g%3E%3C/svg%3E");
				mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='680' height='680' viewBox='0 0 680 680'%3E%3Cg fill='none' stroke='%23fff'%3E%3Cpath d='M 44 260 Q 170 90, 340 210 T 636 160' stroke-width='0.85' stroke-opacity='0.22'/%3E%3Cpath d='M 96 540 Q 260 440, 420 520 T 620 460' stroke-width='0.75' stroke-opacity='0.16' stroke-dasharray='3 8'/%3E%3Cpath d='M486 102v20M476 112h20' stroke-width='0.75' stroke-opacity='0.52'/%3E%3Cpath d='M148 248v16M140 256h16' stroke-width='0.7' stroke-opacity='0.46'/%3E%3Cpath d='M252 489v18M243 498h18' stroke-width='0.7' stroke-opacity='0.48'/%3E%3C/g%3E%3Cg fill='%23fff'%3E%3Ccircle cx='96' cy='84' r='1.4' fill-opacity='0.84'/%3E%3Ccircle cx='284' cy='56' r='1.15' fill-opacity='0.70'/%3E%3Ccircle cx='486' cy='112' r='1.7' fill-opacity='0.94'/%3E%3Ccircle cx='612' cy='198' r='1.25' fill-opacity='0.74'/%3E%3Ccircle cx='148' cy='256' r='1.55' fill-opacity='0.88'/%3E%3Ccircle cx='340' cy='210' r='1.4' fill-opacity='0.84'/%3E%3Ccircle cx='544' cy='346' r='1.3' fill-opacity='0.78'/%3E%3Ccircle cx='78' cy='442' r='1.2' fill-opacity='0.72'/%3E%3Ccircle cx='252' cy='498' r='1.65' fill-opacity='0.92'/%3E%3Ccircle cx='420' cy='520' r='1.35' fill-opacity='0.82'/%3E%3Ccircle cx='604' cy='592' r='1.45' fill-opacity='0.84'/%3E%3Ccircle cx='178' cy='626' r='1.1' fill-opacity='0.64'/%3E%3C/g%3E%3C/svg%3E");
				-webkit-mask-size: 680px 680px; mask-size: 680px 680px;
				-webkit-mask-repeat: repeat; mask-repeat: repeat;
				
			}
			/* 亮色：同一套遮罩，只换填充为深青墨水并降透明度；底层光晕反色成档案纸底 */
			[data-theme-plugin="${ID}"][data-theme="light"] .theme-bg-base {
				filter: invert(1) hue-rotate(175deg) saturate(0.75) opacity(0.55);
			}
			/* 亮色不呼吸：关键帧动的是 opacity，会让上面那套墨水曲线在档案纸上发灰 */
			[data-theme-plugin="${ID}"][data-theme="light"] .theme-bg-far {
				background: linear-gradient(135deg, #0b5c58 0%, #1d4c63 100%);
				opacity: 0.52;
				animation: none;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .theme-bg-near {
				background: #0c6d68;
				opacity: 0.52;
			}
			/* 微颗粒 + 暗角：暗色 overlay 提亮噪点，亮色 multiply 压成纸纹 */
			[data-theme-plugin="${ID}"] .theme-bg-grain {
				inset: 0;
				background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E");
				background-size: 180px 180px;
				opacity: 0.04;
			}
			[data-theme-plugin="${ID}"] .theme-bg-vignette {
				inset: 0;
				background: radial-gradient(circle at 50% 45%, transparent 58%, rgba(0, 0, 0, 0.36) 100%);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .theme-bg-grain { opacity: 0.05; }
			[data-theme-plugin="${ID}"][data-theme="light"] .theme-bg-vignette {
				background: radial-gradient(circle at 50% 45%, transparent 58%, rgba(90, 74, 42, 0.14) 100%);
			}
			/* 呼吸只动 opacity（filter 会迫使压在它上面的毛玻璃每帧重新采样），
			   而且只在有悬停能力的设备上挂上：触屏设备背后常驻一层动，玻璃就得反复重采样 */
			@media (hover: hover) {
				[data-theme-plugin="${ID}"] .theme-bg-far { animation: tno-bg-breathe-far 14s ease-in-out infinite; }
			}
			@keyframes tno-bg-breathe-far { 0%, 100% { opacity: 0.78; } 50% { opacity: 0.9; } }
							/* 近景不呼吸：两层常驻动画在手机上是白烧合成 */
			@media (prefers-reduced-motion: reduce) {
				[data-theme-plugin="${ID}"] .theme-bg-base,
				[data-theme-plugin="${ID}"] .theme-bg-far,
				[data-theme-plugin="${ID}"] .theme-bg-near { transform: none; animation: none; }
			}
			/* 上下文条：圆筒 + 渐变 + 微光 */
			[data-theme-plugin="${ID}"] .ctx-bar {
				height: 5px;
				border: 0;
				background: rgba(84, 220, 211, 0.14);
				padding: 0;
				border-radius: 999px;
			}
			[data-theme-plugin="${ID}"] .ctx-fill {
				border-radius: 999px;
				background: linear-gradient(90deg, var(--accent-strong) 0%, var(--accent) 70%, var(--pi-spark) 100%);
				box-shadow: 0 0 8px rgba(84, 220, 211, 0.45);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-fill { background: var(--yellow); box-shadow: 0 0 8px rgba(242, 196, 90, 0.4); }
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-fill { background: var(--red); box-shadow: 0 0 8px rgba(235, 107, 118, 0.45); }
			/* ===== 思考强度：袖珍「突触星网芯片」调节盘 =====
			   玻璃 + 尖角沿用当前外壳语言：底色与模糊走 --glass-* 令牌（触屏自动降级），
			   圆角吃 --radius-sm（本主题为 0）。弹层只留星网画布与一排方角短杠。 */
			[data-theme-plugin="${ID}"] .ct-pop-think {
				/* 外壳宽度交给基座（按内容收窄并居中），这里只管盘面自身的尺寸上限：
				   svg 是 width:100%，不设上限就会跟着输入区一路拉宽。 */
				width: auto;
				min-width: 0;
				padding: 6px;
				border-radius: var(--radius-sm);
				border: 1px solid var(--border);
				background: var(--surface-2);
				background: var(--glass-bg);
				backdrop-filter: var(--glass-filter);
				-webkit-backdrop-filter: var(--glass-filter);
				box-shadow: 0 14px 32px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.09);
			}
			[data-theme-plugin="${ID}"][data-theme="light"] .ct-pop-think {
				box-shadow: 0 12px 26px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.55);
			}
			[data-theme-plugin="${ID}"] .ct-pop-think .pop-title { display: none; }
			/* 基座给 .pop-body 12px 内边距，袖珍盘里只留弹层自己的 6px */
			[data-theme-plugin="${ID}"] .ct-pop-think .pop-body { padding: 0; gap: 0; max-height: none; overflow: visible; }
			[data-theme-plugin="${ID}"] .tno-syn { display: grid; gap: 5px; }
			/* 凹陷 CRT 视窗：整个面板就是拖动区 */
			[data-theme-plugin="${ID}"] .tno-syn-stage {
				position: relative;
				width: min(200px, 58vw);
				height: 132px;
				border-radius: var(--radius-sm);
				background: var(--code-bg);
				border: 1px solid var(--border);
				box-shadow: inset 0 1px 8px rgba(0, 0, 0, 0.55);
				overflow: hidden;
				cursor: grab;
				touch-action: none;
				outline: none;
			}
			[data-theme-plugin="${ID}"] .tno-syn-stage:active { cursor: grabbing; }
			[data-theme-plugin="${ID}"] .tno-syn.locked .tno-syn-stage,
			[data-theme-plugin="${ID}"] .tno-syn.locked .tno-syn-stage:active { cursor: default; }
			[data-theme-plugin="${ID}"] .tno-syn.locked .tno-syn-wire i { display: none; }
			[data-theme-plugin="${ID}"] .tno-syn-stage:focus-visible { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent-soft), inset 0 1px 8px rgba(0, 0, 0, 0.55); }
			[data-theme-plugin="${ID}"][data-theme="light"] .tno-syn-stage {
				box-shadow: inset 0 1px 4px rgba(24, 24, 21, 0.14);
			}
			/* v3 偏振虹彩菌丝盘：底纹、菌丝、六边形 Π 核全部画在同一块高分 canvas 上 */
			[data-theme-plugin="${ID}"] .tno-syn-canvas { display: block; width: 100%; height: 100%; }
			[data-theme-plugin="${ID}"] .tno-syn-code,
			[data-theme-plugin="${ID}"] .tno-syn-dots,
			[data-theme-plugin="${ID}"] .tno-syn-wire i { transition: color 0.18s var(--ease-std), background 0.18s var(--ease-std), box-shadow 0.18s var(--ease-std); }
			/* HUD：左上档位简码，右上荧光管微点 */
			[data-theme-plugin="${ID}"] .tno-syn-code {
				position: absolute;
				top: 3px;
				left: 4px;
				pointer-events: none;
				color: var(--syn, var(--accent));
				font: 0.56rem/1 ui-monospace, "SF Mono", Menlo, monospace;
				letter-spacing: 0.1em;
			}
			[data-theme-plugin="${ID}"] .tno-syn-dots {
				position: absolute;
				top: 4px;
				right: 4px;
				display: flex;
				gap: 2px;
				pointer-events: none;
			}
			[data-theme-plugin="${ID}"] .tno-syn-dots i {
				width: 4px;
				height: 4px;
				border-radius: 1px;
				background: var(--border);
				opacity: 0.6;
			}
			[data-theme-plugin="${ID}"] .tno-syn-dots i.on {
				background: var(--syn, var(--accent));
				opacity: 1;
				box-shadow: 0 0 4px var(--syn, var(--accent));
			}
			/* 底边游丝 + 5×7 方角游标 */
			[data-theme-plugin="${ID}"] .tno-syn-wire {
				position: absolute;
				inset: auto 0 0;
				height: 12px;
				display: flex;
				align-items: flex-end;
				padding: 0 4px 3px;
				background: linear-gradient(180deg, transparent 0%, var(--code-bg) 62%);
				pointer-events: none;
			}
			[data-theme-plugin="${ID}"] .tno-syn-wire::before {
				content: "";
				position: absolute;
				left: 4px;
				right: 4px;
				bottom: 4px;
				height: 2px;
				background: var(--border);
				opacity: 0.6;
			}
			[data-theme-plugin="${ID}"] .tno-syn-wire i {
				position: absolute;
				bottom: 1.5px;
				left: 0;
				width: 5px;
				height: 7px;
				border-radius: 1px;
				background: var(--syn, var(--accent));
				box-shadow: 0 0 6px var(--syn, var(--accent));
			}
			/* 刻度行：每档一根无字方角短杠，点一下直达 */
			[data-theme-plugin="${ID}"] .tno-syn-detents {
				display: grid;
				grid-auto-flow: column;
				grid-auto-columns: 1fr;
				gap: 2px;
				justify-items: center;
			}
			[data-theme-plugin="${ID}"] .tno-syn-bar {
				width: 100%;
				height: 10px;
				padding: 0;
				display: grid;
				place-items: center;
				border: 0;
				border-radius: var(--radius-sm);
				background: none;
				cursor: pointer;
			}
			[data-theme-plugin="${ID}"] .tno-syn-bar::before {
				content: "";
				width: 10px;
				height: 2.5px;
				border-radius: 1px;
				background: var(--border);
				transition: width 0.14s var(--ease-std), height 0.14s var(--ease-std), background 0.14s var(--ease-std);
			}
			[data-theme-plugin="${ID}"] .tno-syn-bar.on::before {
				width: 16px;
				height: 3px;
				background: var(--syn, var(--accent));
				box-shadow: 0 0 6px var(--syn, var(--accent));
			}
			@media (hover: hover) {
				[data-theme-plugin="${ID}"] .tno-syn-bar:hover::before { background: var(--accent); opacity: 0.75; }
			}
			/* MAX 档：机箱外框克制地珊瑚红呼吸 */
			[data-theme-plugin="${ID}"] .tno-syn.max .tno-syn-stage { animation: tno-syn-max 3.2s ease-in-out infinite; }
			@keyframes tno-syn-max {
				0%, 100% { box-shadow: inset 0 1px 8px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(235, 107, 118, 0.22); }
				50% { box-shadow: inset 0 1px 8px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(235, 107, 118, 0.46); }
			}
			@media (prefers-reduced-motion: reduce) {
				[data-theme-plugin="${ID}"] .tno-syn-halo,
				[data-theme-plugin="${ID}"] .tno-syn.max .tno-syn-stage { animation: none; }
				[data-theme-plugin="${ID}"] .tno-syn-lit path,
				[data-theme-plugin="${ID}"] .tno-syn-node,
				[data-theme-plugin="${ID}"] .tno-syn-bar::before { transition: none; }
			}
			@media (prefers-reduced-motion: reduce) {
				[data-theme-plugin="${ID}"] * {
					animation-duration: 0.01ms !important;
					animation-iteration-count: 1 !important;
					transition-duration: 0.01ms !important;
				}
			}
		`,
		piMotion: {
			// 保留：彻底锁定机身刚性，重型机械按键按压回弹
			damp: 34,
			states: {
				space: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }),
				thinking: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0.85 }),
				tool: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 1.0 }),
				loading: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0.7 }),
			},
			onClick: () => ({
				sx: 0.92,
				sy: 0.92,
				rot: 0,
				lw: 5.0,
				spark: 1.0,
			}),
		},
	};

	const engine = window.PiThemeEngine;
	const result = engine.validate(plugin);
	if (!result.valid) throw new Error(result.errors.join("\n"));
	engine.register(plugin);
})();
