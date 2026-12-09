// TNO · 神经核控 1962 (tno-neural-1962) — π Mobile 主题插件
// 基于 tno-1962 深度重制：神经芯片大脑思考图标、全套硬核 TNO 战术矢量图标、矢量流光与扫描动效。
(() => {
	const ID = "tno-neural-1962";

	const effortBar = (level) => {
		if (level >= 6) {
			// Lv.6 MAX 核控超频态：能量闪电贯穿核心 + 上下等离子辐射弧 + 四角锁止超频框
			return [
				'<g class="tno-ov-brk">',
				'<polyline points="0.8,6.6 0.8,3.2 4.6,3.2" fill="none" stroke="currentColor" stroke-width="1.3"/>',
				'<polyline points="19.4,3.2 23.2,3.2 23.2,6.6" fill="none" stroke="currentColor" stroke-width="1.3"/>',
				'<polyline points="0.8,17.4 0.8,20.8 4.6,20.8" fill="none" stroke="currentColor" stroke-width="1.3"/>',
				'<polyline points="19.4,20.8 23.2,20.8 23.2,17.4" fill="none" stroke="currentColor" stroke-width="1.3"/>',
				'</g>',
				'<path class="tno-ov-arc tno-ov-top" d="M7.2 3.8L11.2 1.8L15.2 3.8" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square"/>',
				'<path class="tno-ov-arc tno-ov-bot" d="M7.2 20.2L11.2 22.2L15.2 20.2" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square"/>',
				'<polygon points="2.2,6 18.8,6 20.2,7.4 20.2,16.6 18.8,18 2.2,18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
				'<rect x="20.6" y="9.2" width="2.2" height="5.6" fill="currentColor" stroke="none"/>',
				'<rect class="tno-ov-core" x="4.0" y="7.8" width="14.2" height="8.4" fill="currentColor" stroke="none" opacity="0.24"/>',
				'<polygon class="tno-ov-bolt" points="12.6,6.8 7.4,12.7 11.1,12.7 9.8,17.3 15.2,11.2 11.5,11.2" fill="currentColor" stroke="none"/>',
			].join("");
		}
		const bars = [0, 1, 2, 3, 4].map((i) => {
			const x = (4.2 + i * 2.9).toFixed(1);
			const active = i < level;
			return `<rect x="${x}" y="8.2" width="2.1" height="7.6" fill="currentColor" stroke="none" opacity="${active ? "1" : "0.16"}"/>`;
		}).join("");
		return `<polygon points="2.2,6 18.8,6 20.2,7.4 20.2,16.6 18.8,18 2.2,18" stroke-width="1.5"/><rect x="20.6" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/>${bars}`;
	};

	const plugin = {
		id: ID,
		name: "TNO · 神经核控 1962",
		swatch: "#34f5e6",
		tokens: {
			common: {
				"--radius-sm": "0px",
				"--radius": "0px",
				"--radius-md": "0px",
				"--radius-lg": "0px",
				"--radius-pill": "0px",
			},
			dark: {
				"--accent": "#34f5e6",
				"--accent-strong": "#0fb5a8",
				"--pi-spark": "#a6fff7",
				"--accent-bg": "#092a2e",
				"--accent-ink": "#031214",
				"--accent-soft": "rgba(52, 245, 230, 0.20)",
				"--caret": "#34f5e6",
				"--surface-0": "#050d10",
				"--surface-1": "#0a171c",
				"--surface-2": "#0f2228",
				"--surface-3": "#153038",
				"--user-bg": "#0b1e24",
				"--code-bg": "#040a0c",
				"--border": "#1b5258",
				"--border-hover": "#34f5e6",
				"--text": "#dcf7f5",
				"--muted": "#6ba3a4",
				"--green": "#4be38a",
				"--red": "#ff4d5e",
				"--yellow": "#f5be48",
				"--green-bg": "#0a2418",
				"--red-bg": "#2c0e14",
				"--yellow-bg": "#271d0a",
				"--red-ink": "#ffa3ac",
				"--green-soft": "rgba(75, 227, 138, 0.18)",
				"--yellow-soft": "rgba(245, 190, 72, 0.18)",
			},
			light: {
				"--accent": "#0a6b67",
				"--accent-strong": "#064c49",
				"--pi-spark": "#14b8a6",
				"--accent-bg": "#daeae7",
				"--accent-ink": "#f7f4eb",
				"--accent-soft": "rgba(10, 107, 103, 0.15)",
				"--caret": "#0a6b67",
				"--surface-0": "#ebe5d5",
				"--surface-1": "#e1dac7",
				"--surface-2": "#f3eee2",
				"--surface-3": "#d5ccb6",
				"--user-bg": "#dfd7c3",
				"--code-bg": "#e4ddcb",
				"--border": "#968d78",
				"--border-hover": "#0a6b67",
				"--text": "#181714",
				"--muted": "#585449",
				"--green": "#187640",
				"--red": "#b4232c",
				"--yellow": "#9c6b08",
				"--green-bg": "#dcece1",
				"--red-bg": "#f3dddd",
				"--yellow-bg": "#efe5c9",
				"--red-ink": "#9e1c24",
				"--green-soft": "rgba(24, 118, 64, 0.14)",
				"--yellow-soft": "rgba(156, 107, 8, 0.14)",
			},
		},
		icons: {
			// 48x48 冷战大型机 · 编程指令核 Π（四角火控框 + 代码括号轨 + 3-Bit 寄存器 + 激光扫描线 + 十字锁敌 + 命令行光标）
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

			// 20x20 神经芯片大脑：左半球生物脑回 + 右半球电路发散节点
			thinking: [
				'<path class="tno-brain-l" d="M9.6 3.2C7.4 3.2 6.1 4.5 5.9 6.0C4.2 6.3 3.2 7.6 3.5 9.3C2.4 10.1 2.4 12.1 3.7 12.9C3.4 14.5 4.4 15.9 6.0 16.0C6.4 17.2 7.8 17.8 9.6 17.2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>',
				'<path class="tno-cortex" d="M6.4 6.8C7.6 6.8 8.2 7.5 8.2 8.4M5.0 10.4C6.5 10.0 7.6 10.7 8.4 11.4M5.8 13.9C7.0 13.7 7.8 14.2 8.4 14.9" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
				'<line class="tno-spine" x1="10.4" y1="3.4" x2="10.4" y2="17.2" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>',
				'<polyline class="tno-trace t1" points="10.4,5.4 12.8,5.4 14.6,3.8" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter"/>',
				'<polyline class="tno-trace t2" points="10.4,8.6 13.6,8.6 15.6,7.4" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter"/>',
				'<polyline class="tno-trace t3" points="10.4,11.8 14.0,11.8 16.0,12.8" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter"/>',
				'<polyline class="tno-trace t4" points="10.4,15.0 12.8,15.0 14.6,16.6" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter"/>',
				'<circle class="tno-node n1" cx="15.8" cy="3.6" r="1.45" fill="currentColor" stroke="none"/>',
				'<circle class="tno-node n2" cx="17.1" cy="7.3" r="1.45" fill="currentColor" stroke="none"/>',
				'<circle class="tno-node n3" cx="17.3" cy="13.0" r="1.45" fill="currentColor" stroke="none"/>',
				'<circle class="tno-node n4" cx="15.8" cy="16.8" r="1.45" fill="currentColor" stroke="none"/>',
			].join(""),

			// 24x24 工具图标组（内含可编排矢量动效部件）
			tool: {
				// 装甲指令终端：带扫描光标条
				bash: [
					'<polygon points="3,4 19,4 21,6 21,20 5,20 3,18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<line x1="3" y1="8" x2="21" y2="8" stroke="currentColor" stroke-width="1.2" opacity="0.55"/>',
					'<polyline class="tno-prompt" points="7,11.2 10.8,13.8 7,16.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
					'<rect class="tno-cursor" x="12.8" y="15.2" width="4.8" height="1.8" fill="currentColor" stroke="none"/>',
				].join(""),
				// 机密档案扫描仪：带上下激光扫描光束
				read: [
					'<polygon points="4,3 15.5,3 20,7.5 20,21 4,21" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<polyline points="15.5,3 15.5,7.5 20,7.5" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<line x1="7.5" y1="11" x2="16.5" y2="11" stroke="currentColor" stroke-width="1.3" opacity="0.6"/>',
					'<line x1="7.5" y1="14.5" x2="16.5" y2="14.5" stroke="currentColor" stroke-width="1.3" opacity="0.6"/>',
					'<line x1="7.5" y1="18" x2="13" y2="18" stroke="currentColor" stroke-width="1.3" opacity="0.6"/>',
					'<line class="tno-scanbar" x1="5" y1="10" x2="19" y2="10" stroke="currentColor" stroke-width="1.8"/>',
				].join(""),
				// 全息蓝图蚀刻器：带激光蚀刻路径
				write: [
					'<polygon points="4,3.5 16,3.5 20,7.5 20,20.5 4,20.5" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<polyline class="tno-beam" points="7.5,14.5 11,11 13.5,13.5 17,9.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/>',
					'<rect x="7.5" y="17" width="9" height="1.5" fill="currentColor" stroke="none" opacity="0.6"/>',
				].join(""),
				// 激光矢量刻刀：精确切角刻录
				edit: [
					'<polygon points="15.2,3.2 20.8,8.8 9.2,20.4 3.6,20.4 3.6,14.8" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<line x1="12.6" y1="5.8" x2="18.2" y2="11.4" stroke="currentColor" stroke-width="1.4"/>',
					'<line class="tno-beam" x1="12" y1="20.4" x2="21" y2="20.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
				].join(""),
				// 雷达示波器搜索：圆形雷达盘 + 扫描指针 + 目标回波
				grep: [
					'<polygon points="11,3 17,5.5 19.5,11.5 17,17.5 11,20 5,17.5 2.5,11.5 5,5.5" fill="none" stroke="currentColor" stroke-width="1.5"/>',
					'<line x1="16.5" y1="17" x2="21.5" y2="21.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="square"/>',
					'<line class="tno-sweep" x1="11" y1="11.5" x2="11" y2="5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>',
					'<circle class="tno-ping" cx="14.2" cy="9.2" r="1.4" fill="currentColor" stroke="none"/>',
				].join(""),
				// 卫星轨道锁敌框：四角准星收缩锁定
				find: [
					'<g class="tno-lock">',
					'<polyline points="3,8 3,3 8,3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="16,3 21,3 21,8" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="21,16 21,21 16,21" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'<polyline points="8,21 3,21 3,16" fill="none" stroke="currentColor" stroke-width="1.7"/>',
					'</g>',
					'<rect x="9.5" y="9.5" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.5"/>',
					'<rect x="11.2" y="11.2" width="1.6" height="1.6" fill="currentColor" stroke="none"/>',
				].join(""),
				// 大型机磁带阵列：三层数据总线 + 状态灯
				ls: [
					'<rect x="3" y="4" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r1" x="5.2" y="5.3" width="2.2" height="1.6" fill="currentColor" stroke="none"/>',
					'<line x1="9.5" y1="6.1" x2="18.5" y2="6.1" stroke="currentColor" stroke-width="1.3"/>',
					'<rect x="3" y="9.9" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r2" x="5.2" y="11.2" width="2.2" height="1.6" fill="currentColor" stroke="none"/>',
					'<line x1="9.5" y1="12" x2="18.5" y2="12" stroke="currentColor" stroke-width="1.3"/>',
					'<rect x="3" y="15.8" width="18" height="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect class="tno-rack r3" x="5.2" y="17.1" width="2.2" height="1.6" fill="currentColor" stroke="none"/>',
					'<line x1="9.5" y1="17.9" x2="18.5" y2="17.9" stroke="currentColor" stroke-width="1.3"/>',
				].join(""),
				// 六边形反应堆核心模块
				default: [
					'<polygon class="tno-hex" points="12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					'<polygon class="tno-core-inner" points="12,7.2 16.2,9.6 16.2,14.4 12,16.8 7.8,14.4 7.8,9.6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
					'<rect x="10.8" y="10.8" width="2.4" height="2.4" fill="currentColor" stroke="none"/>',
				].join(""),
			},

			// 7 档核能燃料棒思考强度
			effort: [0, 1, 2, 3, 4, 5, 6].map(effortBar),

			// 三态防爆护盾权限系统
			permModes: {
				strict: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="8.5" y="11" width="7" height="5.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 11V9.2a2 2 0 0 1 4 0V11" fill="none" stroke="currentColor" stroke-width="1.5"/>',
				ask: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="9.6,9.2 11,7.8 13.4,7.8 14.6,9.2 14.6,10.8 12,12.4 12,13.8" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="11.1" y="15.4" width="1.8" height="1.8" fill="currentColor" stroke="none"/>',
				allow: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><polygon points="13.2,6.8 8.4,12.8 12,12.8 10.8,17.4 15.8,11.2 12.2,11.2" fill="currentColor" stroke="none"/>',
			},
			perm: '<polygon points="12,2.5 20,6 20,13.5 12,21.5 4,13.5 4,6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="10.2" y="10.2" width="3.6" height="3.6" fill="currentColor" stroke="none"/>',

			// 指令三态
			bang: {
				m0: '<polyline points="5,7 11,12 5,17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/><line x1="12.5" y1="17" x2="19.5" y2="17" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
				m1: '<polygon points="12,3 21,19.5 3,19.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="8.8" x2="12" y2="14" stroke="currentColor" stroke-width="1.8"/><rect x="11" y="15.8" width="2" height="2" fill="currentColor" stroke="none"/>',
				m2: '<line x1="8.5" y1="4.5" x2="8.5" y2="14.5" stroke="currentColor" stroke-width="2.1"/><rect x="7.4" y="17" width="2.2" height="2.2" fill="currentColor" stroke="none"/><line x1="15.5" y1="4.5" x2="15.5" y2="14.5" stroke="currentColor" stroke-width="2.1"/><rect x="14.4" y="17" width="2.2" height="2.2" fill="currentColor" stroke="none"/>',
			},

			// 电磁轨道发射箭（发送）
			send: '<polygon points="3,4.5 21.5,12 3,19.5 6.8,12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="miter"/><line x1="6.8" y1="12" x2="14.5" y2="12" stroke="currentColor" stroke-width="1.6"/>',
			// 核控紧急中止八角闸
			stop: '<polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="8.8" y="8.8" width="6.4" height="6.4" fill="currentColor" stroke="none"/>',
			// 液压数据压缩钳
			compact: '<polyline class="tno-jaw-l" points="3,7 8.5,12 3,17" fill="none" stroke="currentColor" stroke-width="1.8"/><polyline class="tno-jaw-r" points="21,7 15.5,12 21,17" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="10.6" y="6" width="2.8" height="12" fill="currentColor" stroke="none"/>',
			// 量子处理器芯片（模型）
			model: '<rect x="6.5" y="6.5" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9.8" y="9.8" width="4.4" height="4.4" fill="currentColor" stroke="none"/><line x1="9.5" y1="3" x2="9.5" y2="6.5" stroke="currentColor" stroke-width="1.4"/><line x1="14.5" y1="3" x2="14.5" y2="6.5" stroke="currentColor" stroke-width="1.4"/><line x1="9.5" y1="17.5" x2="9.5" y2="21" stroke="currentColor" stroke-width="1.4"/><line x1="14.5" y1="17.5" x2="14.5" y2="21" stroke="currentColor" stroke-width="1.4"/><line x1="3" y1="9.5" x2="6.5" y2="9.5" stroke="currentColor" stroke-width="1.4"/><line x1="3" y1="14.5" x2="6.5" y2="14.5" stroke="currentColor" stroke-width="1.4"/><line x1="17.5" y1="9.5" x2="21" y2="9.5" stroke="currentColor" stroke-width="1.4"/><line x1="17.5" y1="14.5" x2="21" y2="14.5" stroke="currentColor" stroke-width="1.4"/>',
			// 战术控制台终端
			terminal: '<polygon points="3,4 19,4 21,6 21,20 5,20 3,18" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="7,9.5 11,12.5 7,15.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12.5" y1="15.5" x2="17" y2="15.5" stroke="currentColor" stroke-width="1.6"/>',
			// 矢量刷新环
			refresh: '<polyline points="19,5 19,10 14,10" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="5,19 5,14 10,14" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18.8 10A7.2 7.2 0 0 0 6.2 7.6M5.2 14a7.2 7.2 0 0 0 12.6 2.4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
			// 轨道转向（插队引导）
			steer: '<polyline points="4,18 11,11 19,11" fill="none" stroke="currentColor" stroke-width="1.7"/><polyline points="15,7 19,11 15,15" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3" y="5" width="4" height="4" fill="currentColor" stroke="none"/>',
			// 任务队列堆栈
			queue: '<rect x="3" y="5" width="18" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="10.4" width="14" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="15.8" width="10" height="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="17.5,14.5 21,17.4 17.5,20.3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
			ui: {
				planOff: '<rect x="3.5" y="4" width="17" height="16" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="7.5,12 10.5,15 16.5,9" fill="none" stroke="currentColor" stroke-width="1.7"/>',
				planOn: '<polygon points="12,3 20,7 20,17 12,21 4,17 4,7" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="9" y="11" width="6" height="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.2 11V9.3a1.8 1.8 0 0 1 3.6 0V11" fill="none" stroke="currentColor" stroke-width="1.5"/>',
				themeEdit: '<polygon points="14.5,3.5 20.5,9.5 9.5,20.5 3.5,20.5 3.5,14.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="6" x2="18" y2="12" stroke="currentColor" stroke-width="1.4"/>',
				themeAdd: '<rect x="3.5" y="3.5" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="12" y1="7.5" x2="12" y2="16.5" stroke="currentColor" stroke-width="1.8"/><line x1="7.5" y1="12" x2="16.5" y2="12" stroke="currentColor" stroke-width="1.8"/>',
				// 工具执行情况三态: 默认 ✓ / ✗ / 呼吸点 全部换成核控硬件机构
				toolOk: '<g class="tno-ok-fr" opacity="0.55"><polyline points="2.6,7.4 2.6,2.6 7.4,2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/><polyline points="16.6,2.6 21.4,2.6 21.4,7.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/><polyline points="21.4,16.6 21.4,21.4 16.6,21.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/><polyline points="7.4,21.4 2.6,21.4 2.6,16.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/></g><polyline class="tno-ok-mark" points="6.8,12.6 10.4,16 17.2,8.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>',
				toolError: '<polygon class="tno-er-gate" points="8.2,2.8 15.8,2.8 21.2,8.2 21.2,15.8 15.8,21.2 8.2,21.2 2.8,15.8 2.8,8.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="miter"/><g class="tno-er-x"><line x1="9.2" y1="9.2" x2="14.8" y2="14.8" stroke="currentColor" stroke-width="2.1" stroke-linecap="square"/><line x1="14.8" y1="9.2" x2="9.2" y2="14.8" stroke="currentColor" stroke-width="2.1" stroke-linecap="square"/></g>',
				toolRunning: '<svg class="ic tno-st-run" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" aria-hidden="true" focusable="false"><circle class="tno-run-ring" cx="12" cy="12" r="8" stroke-dasharray="7 5.5"/><line class="tno-run-needle" x1="12" y1="12" x2="12" y2="5.4"/><rect class="tno-run-core" x="10.4" y="10.4" width="3.2" height="3.2" fill="currentColor" stroke="none"/></svg>',
			},
		},
		animations: {
			// 1. 思考图标：神经突触脉冲流 + 节点级联点亮（告别简单旋转）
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
			// 2. 思考文字：示波器光束扫频（告别廉价闪烁）
			thinkingLabel: `
				details.thinking.streaming summary .tlabel {
					letter-spacing: 0.08em;
					background: linear-gradient(90deg, var(--muted) 0%, var(--accent) 42%, var(--pi-spark) 50%, var(--accent) 58%, var(--muted) 100%);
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
			// 3. 思考块展开/收起：精密机械倾角锁止
			thinkingToggle: `
				details.thinking summary .tri {
					transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), color 0.2s ease;
				}
				details.thinking[open] summary .tri {
					transform: scale(1.08) translateX(1px);
					color: var(--accent);
				}
			`,
			// 4. 工具执行中：按各工具硬件特性分别编排（激光扫描 / 雷达指针 / 轨道锁敌 / 数据总线）
			toolIconRunning: `
				details.tool-exec.running summary .ic {
					color: var(--accent);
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
			// 5. 工具完成/异常：锁止归位
			toolIconDone: `
				details.tool-exec.ok summary .ic {
					color: var(--accent);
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
				/* 右侧执行情况标记: 语义色必须压过上面的 .ic 主色规则 */
				details.tool-exec.ok summary .status .ic { color: var(--green); }
				details.tool-exec.error summary .status .ic { color: var(--red); }
				details.tool-exec.ok summary .status .tno-ok-mark {
					stroke-dasharray: 15;
					animation: tno-status-strike 0.34s cubic-bezier(0.22, 1, 0.36, 1) 1 both;
				}
				details.tool-exec.ok summary .status .tno-ok-fr {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-status-frame 0.44s cubic-bezier(0.16, 1, 0.3, 1) 1 both;
				}
				details.tool-exec.error summary .status .tno-er-gate {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-status-alarm 0.5s steps(3) 1 both;
				}
				details.tool-exec.error summary .status .tno-er-x {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-status-x-slam 0.3s cubic-bezier(0.36, 0.07, 0.19, 0.97) 1 both;
				}
				@keyframes tno-status-strike {
					0% { stroke-dashoffset: 15; opacity: 0.25; }
					55% { opacity: 1; }
					100% { stroke-dashoffset: 0; opacity: 1; }
				}
				@keyframes tno-status-frame {
					0% { transform: scale(1.24); opacity: 0.15; }
					100% { transform: scale(1); opacity: 0.55; }
				}
				@keyframes tno-status-alarm {
					0% { opacity: 0.2; }
					33% { opacity: 1; }
					66% { opacity: 0.45; }
					100% { opacity: 0.9; }
				}
				@keyframes tno-status-x-slam {
					0% { transform: scale(1.5); opacity: 0; }
					60% { transform: scale(0.92); opacity: 1; }
					100% { transform: scale(1); opacity: 1; }
				}
			`,
			// 6. 工具运行点：同心声呐波扩散环
			toolPulse: `
				.status .pulse,
				.tm-item.running .st {
					position: relative;
					background: var(--accent);
					box-shadow: 0 0 0 0 var(--accent-soft);
					animation: tno-sonar-ring 1.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
				}
				@keyframes tno-sonar-ring {
					0% { box-shadow: 0 0 0 0 var(--accent-soft); transform: scale(0.95); }
					65% { box-shadow: 0 0 0 6px rgba(52, 245, 230, 0); transform: scale(1.05); }
					100% { box-shadow: 0 0 0 0 rgba(52, 245, 230, 0); transform: scale(0.95); }
				}
				/* 工具行右侧运行标记: 用 icons.ui.toolRunning 的声呐机构替换呼吸点 */
				details.tool-exec.running summary .status .ic { color: var(--accent); }
				.status .tno-st-run { overflow: visible; }
				.status .tno-run-ring {
					transform-box: view-box;
					transform-origin: 12px 12px;
					animation: tno-run-ring-rot 1.9s linear infinite;
				}
				.status .tno-run-needle {
					transform-box: view-box;
					transform-origin: 12px 12px;
					animation: tno-run-needle-sweep 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite;
				}
				.status .tno-run-core {
					transform-box: fill-box;
					transform-origin: center;
					animation: tno-run-core-step 0.76s steps(2) infinite;
				}
				@keyframes tno-run-ring-rot {
					from { transform: rotate(0deg); }
					to { transform: rotate(360deg); }
				}
				@keyframes tno-run-needle-sweep {
					0%, 100% { transform: rotate(-38deg); opacity: 0.55; }
					50% { transform: rotate(38deg); opacity: 1; }
				}
				@keyframes tno-run-core-step {
					0%, 100% { transform: scale(0.72); opacity: 0.45; }
					50% { transform: scale(1.18); opacity: 1; }
				}
			`,
			// 7. 思考强度切换：机械闸门滑入锁止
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
					0%, 100% { transform: scale(1); opacity: 0.7; }
					50% { transform: scale(1.06); opacity: 1; }
				}
			`,
			// 8. 权限三态切换：防爆护盾切入锁定
			permTransition: `
				.perm-ic > svg {
					transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
					transform: translateY(-4px) scale(0.86);
				}
				.perm-ic > svg.on {
					transform: translateY(0) scale(1);
				}
			`,
			// 9. 压缩上下文：液压夹钳向内挤压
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
			// 10. 发送就绪：电磁轨道蓄能前倾
			sendReady: `
				#btn-send.ready svg {
					transform: translateX(1.5px);
					transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
				}
			`,
			// 11. π 形态一：冷战待机值守（零飘摇，底栏命令行光标机械步进待命）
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
			// 12. π 形态二：大型机破译编译（水平激光鼓扫频 + 3-Bit 移位寄存器 + 代码括号锁紧）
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
			// 13. π 形态三：战术火控执行（四角准星机械锁紧 + 十字棘轮 90° 步进 + 代码轨脉冲）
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
			// 14. π 形态四：电传打字机发报 / 载波同步（命令行光标 4 步阶跃推进 + 回车复位）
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
			// 15. π 点击反馈：冷战重型微动开关硬锁回弹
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
		css: `
			[data-theme-plugin="${ID}"] body {
				font-variant-numeric: tabular-nums;
				letter-spacing: 0.015em;
			}
			/* 暗色 CRT 极细扫描线与边缘暗角（不遮挡点击，遵守减弱动态） */
			[data-theme-plugin="${ID}"]:not([data-theme="light"]) #screen-chat::after {
				content: "";
				position: fixed;
				inset: 0;
				pointer-events: none;
				z-index: 90;
				background:
					repeating-linear-gradient(
						0deg,
						rgba(0, 0, 0, 0) 0px,
						rgba(0, 0, 0, 0) 2px,
						rgba(0, 0, 0, 0.13) 2px,
						rgba(0, 0, 0, 0.13) 3px
					),
					radial-gradient(circle at 50% 45%, transparent 64%, rgba(0, 0, 0, 0.34) 100%);
			}
			/* 战略顶栏：深青渐变 + 1px 电光青底轨 */
			[data-theme-plugin="${ID}"] .topbar.chat-top {
				background: linear-gradient(180deg, var(--surface-2) 0%, var(--surface-0) 100%);
				border-bottom: 1px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .chat-title {
				font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, "PingFang SC", monospace;
				letter-spacing: 0.06em;
				text-transform: uppercase;
			}
			/* 分段刻度上下文指示条 */
			[data-theme-plugin="${ID}"] .ctx-bar {
				height: 6px;
				border: 1px solid var(--border);
				background: var(--surface-0);
				padding: 1px;
			}
			[data-theme-plugin="${ID}"] .ctx-fill {
				background: repeating-linear-gradient(
					90deg,
					var(--accent) 0px,
					var(--accent) 6px,
					var(--surface-0) 6px,
					var(--surface-0) 8px
				);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-fill {
				background: repeating-linear-gradient(90deg, var(--yellow) 0px, var(--yellow) 6px, var(--surface-0) 6px, var(--surface-0) 8px);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-fill {
				background: repeating-linear-gradient(90deg, var(--red) 0px, var(--red) 6px, var(--surface-0) 6px, var(--surface-0) 8px);
			}
			[data-theme-plugin="${ID}"] .ctx-label {
				color: var(--accent);
				font-weight: 700;
				letter-spacing: 0.04em;
			}
			/* 用户指令条：45° 战术切角 + 左侧电光青主轨 */
			[data-theme-plugin="${ID}"] .msg-user {
				background: var(--user-bg);
				border-left: 2px solid var(--accent);
				border-top: 1px solid var(--border);
				border-right: 1px solid var(--border);
				border-bottom: 1px solid var(--border);
				clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%);
			}
			/* 引用与代码块：仪器读数盒 */
			[data-theme-plugin="${ID}"] .md blockquote {
				border-left: 2px solid var(--yellow);
				border-top: 1px solid var(--border);
				border-right: 1px solid var(--border);
				border-bottom: 1px solid var(--border);
				background: var(--surface-1);
			}
			[data-theme-plugin="${ID}"] .md code {
				border-color: var(--border);
				color: var(--accent);
				background: var(--surface-1);
			}
			[data-theme-plugin="${ID}"] .codeblock {
				border: 1px solid var(--border);
				clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%);
			}
			[data-theme-plugin="${ID}"] .codeblock-head {
				background: linear-gradient(90deg, var(--surface-2), var(--surface-1));
				border-bottom: 1px solid var(--border);
				color: var(--accent);
				font-family: ui-monospace, Menlo, monospace;
				letter-spacing: 0.06em;
				text-transform: uppercase;
			}
			/* 思考与工具行：军用遥测日志轨道 */
			[data-theme-plugin="${ID}"] details.thinking summary .tlabel,
			[data-theme-plugin="${ID}"] .tool-label {
				letter-spacing: 0.06em;
				color: var(--accent);
			}
			[data-theme-plugin="${ID}"] details.thinking .thinking-body,
			[data-theme-plugin="${ID}"] .tool-body {
				border-left: 1px solid var(--accent);
			}
			/* 底部核控台输入区 */
			[data-theme-plugin="${ID}"] .composer {
				background: linear-gradient(180deg, var(--surface-1) 0%, var(--surface-0) 100%);
				border-top: 1px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea {
				border: 1px solid var(--border);
				background: var(--surface-0);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea:focus {
				border-color: var(--accent);
			}
			/* 机密弹层与底部抽屉 */
			[data-theme-plugin="${ID}"] .ct-pop,
			[data-theme-plugin="${ID}"] .pending-dialog,
			[data-theme-plugin="${ID}"] .menu-panel {
				border: 1px solid var(--accent);
			}
			[data-theme-plugin="${ID}"] .menu-handle {
				width: 48px;
				height: 2px;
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
				border: 1px solid var(--text);
			}
			@media (hover: hover) {
				[data-theme-plugin="${ID}"] .tool-row:hover,
				[data-theme-plugin="${ID}"] details.thinking summary:hover {
					border-color: var(--border-hover);
				}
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
			// 彻底锁定机身刚性（告别飘摇拉伸），所有冷战编程动效由 4 态 SVG 内部精密硬件机构驱动
			damp: 34,
			states: {
				space: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }),
				thinking: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0.85 }),
				tool: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 1.0 }),
				loading: () => ({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0.7 }),
			},
			// 重型机械按键按压回弹（无歪斜抖动）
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