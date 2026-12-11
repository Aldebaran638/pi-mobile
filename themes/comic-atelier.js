// 漫彩画室（Comic Atelier · 浪漫手绘版）— π Mobile 文艺漫画与水彩绘画主题插件
// 独立重塑全部图标形态、水彩画室色彩、浪漫手绘动效与华尔兹式 π 物理阻尼。
(() => {
	const ID = "comic-atelier";

	// 7 档水彩调色盘颜料点（24x24）：空心线稿圆环逐颗绽放为饱满颜料点，满载绽放四角星芒
	const buildWatercolorEffort = (filled, maxAura) => {
		const dabs = [
			[5.8, 9.6], [10.0, 9.6], [14.2, 9.6],
			[5.8, 14.4], [10.0, 14.4], [14.2, 14.4]
		];
		const circles = dabs.map(([cx, cy], idx) => {
			const on = idx < filled;
			return on
				? `<circle cx="${cx}" cy="${cy}" r="1.45" fill="currentColor" stroke="none"/>`
				: `<circle cx="${cx}" cy="${cy}" r="1.3" fill="none" stroke="currentColor" stroke-width="1.05" opacity="0.32"/>`;
		}).join("");
		const aura = maxAura
			? '<path d="M12 1.8v1.6M12 20.6v1.6M1.8 12h1.6M20.6 12h1.6M4.4 4.4l1.1 1.1M18.5 18.5l1.1 1.1M19.6 4.4l-1.1 1.1M5.5 18.5l-1.1 1.1" stroke="currentColor" stroke-width="1.25" opacity="0.72"/>'
			: "";
		return (
			aura +
			'<rect x="2.6" y="5.6" width="15.2" height="12.8" rx="4.2" stroke-width="1.6"/>' +
			'<path d="M17.8 9.2c1.9 0 3.2 1.2 3.2 2.8s-1.3 2.8-3.2 2.8" stroke-width="1.5"/>' +
			circles
		);
	};

	const plugin = {
		id: ID,
		name: "漫彩画室",
		swatch: "#ff6b8b",
		tokens: {
			common: {
				"--radius-sm": "8px",
				"--radius": "14px",
				"--radius-md": "18px",
				"--radius-lg": "24px",
				"--radius-pill": "999px"
			},
			dark: {
				/* 星空画室：夜幕靛紫水彩纸 + 珊瑚玫瑰主色 + 柠檬月光微光 */
				"--accent": "#ff6b8b",
				"--accent-strong": "#ff4772",
				"--pi-spark": "#ffe066",
				"--accent-bg": "#381c2e",
				"--accent-ink": "#1a0a14",
				"--accent-soft": "rgba(255, 107, 139, 0.20)",
				"--caret": "#ffe066",
				/* 4 档夜色画布表面层级 */
				"--surface-0": "#141120",
				"--surface-1": "#1d182e",
				"--surface-2": "#26203c",
				"--surface-3": "#332b4f",
				"--user-bg": "#2e2347",
				"--code-bg": "#0f0c19",
				"--border": "#463c6b",
				"--border-hover": "#ff6b8b",
				"--text": "#fbf6ef",
				"--muted": "#b2a6cc",
				/* 浪漫画材功能语义色（薄荷水彩 / 玫瑰朱砂 / 暖阳蜡笔） */
				"--green": "#43e0b5",
				"--red": "#ff5e73",
				"--yellow": "#ffe066",
				"--green-bg": "#123029",
				"--red-bg": "#3a1722",
				"--yellow-bg": "#352a13",
				"--red-ink": "#ffc0c9",
				"--green-soft": "rgba(67, 224, 181, 0.17)",
				"--yellow-soft": "rgba(255, 224, 102, 0.19)"
			},
			light: {
				/* 晨光手账：柔暖奶油棉纸 + 玫瑰绯红马克笔 + 暖杏水彩底 */
				"--accent": "#d62d54",
				"--accent-strong": "#b51b3f",
				"--pi-spark": "#f59e0b",
				"--accent-bg": "#ffe6ec",
				"--accent-ink": "#fffdf9",
				"--accent-soft": "rgba(214, 45, 84, 0.14)",
				"--caret": "#d62d54",
				/* 4 档奶油速写纸表面层级 */
				"--surface-0": "#fdf8ef",
				"--surface-1": "#f6ede0",
				"--surface-2": "#fffefa",
				"--surface-3": "#ece0cc",
				"--user-bg": "#fff0d6",
				"--code-bg": "#f7f0e4",
				"--border": "#cdbba2",
				"--border-hover": "#d62d54",
				"--text": "#21192b",
				"--muted": "#645873",
				/* 日间高对比度画材语义色（WCAG AA+） */
				"--green": "#0c8a6c",
				"--red": "#c81d42",
				"--yellow": "#985900",
				"--green-bg": "#dcf6ef",
				"--red-bg": "#fde4ea",
				"--yellow-bg": "#fff0cc",
				"--red-ink": "#9c1432",
				"--green-soft": "rgba(12, 138, 108, 0.13)",
				"--yellow-soft": "rgba(152, 89, 0, 0.14)"
			}
		},
		icons: {
			/* 浪漫花体蘸水笔手绘 π：丝带飘逸顶弧 + 舞动花体笔锋 + 漂浮四芒星花与小月牙（48x48） */
			pi:
				'<path d="M37.5 6.8 Q38.5 10.4 42.1 11.4 Q38.5 12.4 37.5 16 Q36.5 12.4 32.9 11.4 Q36.5 10.4 37.5 6.8 Z" fill="currentColor" stroke="none" opacity="0.9"/>' +
				'<circle cx="9.6" cy="9.8" r="2.1" fill="currentColor" stroke="none" opacity="0.45"/>' +
				'<circle cx="40.2" cy="36.6" r="1.7" fill="currentColor" stroke="none" opacity="0.55"/>' +
				'<path d="M6.8 33.5 C8.5 39.2 13.5 42.2 19.2 41.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2.5 3.2" opacity="0.48" data-fixed-stroke="1"/>' +
				'<path data-pi-stroke="1" d="M8.5 19.2 C13.5 11.2 26.8 11.8 34.8 15.8 C37.2 17 39.5 15.6 40.6 13.4 M19.6 15.4 C17.8 23.8 16.2 31.6 12.6 36.8 C11.4 38.4 9.5 38.2 9 36.8 M29.2 15.4 C27.8 24.6 28.4 33.8 33.8 36.6 C36.2 37.8 38.4 36.6 39.2 34.4" stroke="currentColor" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>',

			/* 破茧成蝶思考图标（20x20）：收起时化为饱满丝绒蚕茧，展开时破茧化蝶展翅绽放，流式思考时蝶舞翩飞 */
			thinking:
				'<g class="cocoon" opacity="0">' +
					'<path d="M10 2.8v2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
					'<ellipse cx="10" cy="11.2" rx="4.6" ry="6.1" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.45"/>' +
					'<path d="M6.2 8.8 Q10 10.4 13.8 8.8 M5.7 11.6 Q10 13.2 14.3 11.6 M6.6 14.4 Q10 15.6 13.4 14.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity="0.72"/>' +
				'</g>' +
				'<g class="butterfly">' +
					'<path class="wing-l" d="M9.6 10.6 C6.8 6.2 2.2 5.4 2.2 9.2 C2.2 11.6 5.2 12.2 7.4 11.8 C4.6 12.8 3.6 15.6 5.8 16.6 C7.6 17.4 9.2 14.8 9.6 12.6 Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>' +
					'<path class="wing-r" d="M10.4 10.6 C13.2 6.2 17.8 5.4 17.8 9.2 C17.8 11.6 14.8 12.2 12.6 11.8 C15.4 12.8 16.4 15.6 14.2 16.6 C12.4 17.4 10.8 14.8 10.4 12.6 Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>' +
					'<path class="bf-body" d="M10 6.8v7.6M10 7.2 C9 5.4 8 4.8 7.2 4.6 M10 7.2 C11 5.4 12 4.8 12.8 4.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
					'<circle class="pollen p1" cx="5.2" cy="3.6" r="0.95" fill="currentColor" stroke="none"/>' +
					'<circle class="pollen p2" cx="14.8" cy="3.6" r="0.95" fill="currentColor" stroke="none"/>' +
				'</g>',

			/* 指令三态：羽毛蘸水笔波浪线 / 毛笔挥洒星芒叹号 / 双笔触浪漫跳动叹号 */
			bang: {
				m0: '<path d="M19.5 4.5c-4.5.4-8.8 3.2-11.2 7.4L5 18.8l6.9-3.3c4.2-2.4 7-6.7 7.6-11z"/><path d="M5 18.8c3.2-1.2 6.8-.2 9.2 1.2M11.2 12.8 14.5 9.5"/>',
				m1: '<path d="M11.6 4.2 C13.2 4 13.6 9.5 12.6 14.2 H10.8 C10.4 9.5 10.6 4.4 11.6 4.2 Z" fill="currentColor" stroke="none"/><circle cx="11.7" cy="18.2" r="2.1" fill="currentColor" stroke="none"/><path d="M17.4 5.2 Q18 7.2 20 7.8 Q18 8.4 17.4 10.4 Q16.8 8.4 14.8 7.8 Q16.8 7.2 17.4 5.2 Z" fill="currentColor" stroke="none" opacity="0.8"/>',
				m2: '<path d="M8.2 4.6 C9.5 4.4 9.8 9.2 9 13.6 H7.4 C7.1 9.2 7.3 4.8 8.2 4.6 Z" fill="currentColor" stroke="none"/><circle cx="8.2" cy="17.8" r="1.8" fill="currentColor" stroke="none"/><path d="M15.4 4.2 C16.8 4 17.2 8.8 16.2 13.4 H14.6 C14.3 8.8 14.5 4.4 15.4 4.2 Z" fill="currentColor" stroke="none"/><circle cx="15.4" cy="17.8" r="1.8" fill="currentColor" stroke="none"/>'
			},

			/* 浪漫手绘输入区操作图标 */
			refresh: '<path d="M19.4 10.8A7.6 7.6 0 1 0 17.8 16.8"/><path d="M19.8 4.8v6h-6"/><path d="M12 9.4 Q12.6 11.4 14.6 12 Q12.6 12.6 12 14.6 Q11.4 12.6 9.4 12 Q11.4 11.4 12 9.4 Z" fill="currentColor" stroke="none"/>',
			/* 四角折纸画框裁切（压缩上下文） */
			compact: '<path class="c-tl" d="M9.4 4.4v3.2a1.8 1.8 0 0 1-1.8 1.8H4.4"/><path class="c-tr" d="M19.6 9.4h-3.2a1.8 1.8 0 0 1-1.8-1.8V4.4"/><path class="c-br" d="M14.6 19.6v-3.2a1.8 1.8 0 0 1 1.8-1.8h3.2"/><path class="c-bl" d="M4.4 14.6h3.2a1.8 1.8 0 0 1 1.8 1.8v3.2"/><path d="M12 9.8 L14.2 12 L12 14.2 L9.8 12 Z" fill="currentColor" stroke="none"/>',
			/* 流星彗尾笔触（转向） */
			steer: '<path d="M17.2 4.2 Q17.9 7.2 20.8 7.9 Q17.9 8.6 17.2 11.6 Q16.5 8.6 13.6 7.9 Q16.5 7.2 17.2 4.2 Z" fill="currentColor" stroke="none"/><path d="M13.5 11.5 C10.2 14.2 7.4 16.6 3.8 19.2"/><path d="M10.4 10.2 C8.2 12 6.2 13.6 4 15" opacity="0.65"/><path d="M14.8 15.2 C12.6 17 10.8 18.4 8.6 20" opacity="0.65"/>',
			/* 叠放明信片队列 */
			queue: '<rect x="3.4" y="4.2" width="11.2" height="5.2" rx="1.8"/><rect x="3.4" y="11.4" width="11.2" height="5.2" rx="1.8"/><path d="M5.5 19.4h7.2"/><path d="M17.8 12.8v6.8M14.4 16.2h6.8"/>',
			/* 折纸信笺纸飞机发送图标（浪漫起飞！） */
			send: '<path d="M20.4 3.8 3.6 10.4l6.4 2.8 2.8 6.4z"/><path d="M20.4 3.8 10 13.2"/><path d="M4.2 19.2c1.4-1.2 2.8-1.2 4-.4" opacity="0.65"/>',
			/* 斜放双段美术橡皮擦 + 橡皮屑（停止） */
			stop: '<path d="M6.4 14.8 13.6 7.6a2.4 2.4 0 0 1 3.4 0l2.2 2.2a2.4 2.4 0 0 1 0 3.4L12.6 19.8H7.8l-1.4-1.4a2.5 2.5 0 0 1 0-3.6z" fill="currentColor" stroke="none"/><path d="M10.2 11l4.8 4.8" stroke="var(--surface-0)" stroke-width="1.8"/><circle cx="17.8" cy="19.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="20.4" cy="17.8" r="0.8" fill="currentColor" stroke="none"/>',
			/* 速写本画框终端 */
			terminal: '<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="3.8"/><path d="m7.2 9.6 3.6 2.6-3.6 2.6"/><path d="M12.6 15h4.2"/>',
			perm: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/>',
			/* 三态火漆 / 漫话 / 展翅星芒权限盾 */
			permModes: {
				strict: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/><circle cx="12" cy="12.2" r="2.7"/><path d="M12 10.6v3.2M10.4 12.2h3.2" stroke-width="1.5"/>',
				ask: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/><path d="M10.1 9.5a2 2 0 0 1 3.7.7c0 1.2-1.8 1.5-1.8 2.4"/><circle cx="12" cy="15.4" r="1.05" fill="currentColor" stroke="none"/>',
				allow: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z" opacity="0.46"/><path d="M12 7.2 Q12.8 10.6 16.2 11.4 Q12.8 12.2 12 15.6 Q11.2 12.2 7.8 11.4 Q11.2 10.6 12 7.2 Z" fill="currentColor" stroke="none"/>'
			},
			/* 穿插画笔的浪漫调色盘模型图标 */
			model: '<path d="M12 3.4a8.6 8.6 0 1 0 0 17.2c1.6 0 2.5-.9 2.5-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.4.9-.6 1.6-.6h1.6A3.9 3.9 0 0 0 21 11.2C21 6.9 17 3.4 12 3.4z"/><circle cx="8.2" cy="10.2" r="1.25" fill="currentColor" stroke="none"/><circle cx="11.8" cy="7.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.7" cy="9.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="8.8" cy="14.4" r="1.25" fill="currentColor" stroke="none"/>',

			/* 7 档绽放水彩调色盘 */
			effort: [
				buildWatercolorEffort(0, false),
				buildWatercolorEffort(1, false),
				buildWatercolorEffort(2, false),
				buildWatercolorEffort(3, false),
				buildWatercolorEffort(4, false),
				buildWatercolorEffort(5, false),
				buildWatercolorEffort(6, true)
			],

			/* 14 个浪漫手绘通用 UI 图标 */
			ui: {
				arrowLeft: '<path d="M19 12 C14.5 11.5 9.5 11.8 5.4 12"/><path d="M11.2 6.2 C9 8.4 7.2 10.2 5.4 12 C7.2 13.8 9 15.6 11.2 17.8"/>',
				arrowDown: '<path d="M12 5 C11.6 9.5 11.8 14.2 12 18.6"/><path d="M6.2 12.8 C8.4 15 10.2 16.8 12 18.6 C13.8 16.8 15.6 15 17.8 12.8"/>',
				moreV: '<path d="M12 3.8 L13.8 5.6 L12 7.4 L10.2 5.6 Z" fill="currentColor" stroke="none"/><path d="M12 10.2 L13.8 12 L12 13.8 L10.2 12 Z" fill="currentColor" stroke="none"/><path d="M12 16.6 L13.8 18.4 L12 20.2 L10.2 18.4 Z" fill="currentColor" stroke="none"/>',
				attach: '<path d="m20.8 11.2-8.8 8.8a5.6 5.6 0 0 1-8-8l8.4-8.4a3.8 3.8 0 1 1 5.4 5.4l-8.2 8.2a1.9 1.9 0 0 1-2.7-2.7l7.8-7.8"/>',
				image: '<rect x="3" y="4.5" width="18" height="15" rx="3.4"/><circle cx="8.5" cy="9.4" r="1.7" fill="currentColor" stroke="none"/><path d="m4.8 17.2 4.6-4.4 3.4 3.2 2.4-2.3 3.9 3.5"/>',
				doc: '<path d="M14 4H7.2a2.4 2.4 0 0 0-2.4 2.4v11.2A2.4 2.4 0 0 0 7.2 20h9.6a2.4 2.4 0 0 0 2.4-2.4V9z"/><path d="M14 4v5h5.2"/><path d="M8.4 13.2c1.2-.8 2.4.8 3.6 0s2.4.8 3.4 0"/><path d="M8.4 16.5h5"/>',
				/* 丝带书签插画手账（计划模式关 / 丝带锁态） */
				planOff: '<rect x="3.6" y="4.2" width="16.8" height="15.6" rx="3"/><path d="M3.6 10.4h16.8M10.4 4.2v15.6"/><path d="M14.5 13.5l1.5 1.5 2.4-2.6" stroke-width="1.7"/>',
				planOn: '<rect x="5" y="10.5" width="14" height="9.5" rx="3"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/><path d="M12 13.4 Q12.5 14.8 13.8 15.2 Q12.5 15.6 12 17 Q11.5 15.6 10.2 15.2 Q11.5 14.8 12 13.4 Z" fill="currentColor" stroke="none"/>',
				plus: '<path d="M12 5v14M5 12h14"/>',
				x: '<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>',
				/* 绘本暖阳 & 挂星弯月 */
				sun: '<circle cx="12" cy="12" r="4.1"/><path d="M12 2.2v2.4M12 19.4v2.4M2.2 12h2.4M19.4 12h2.4M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
				moon: '<path d="M19.5 14.8A7.6 7.6 0 1 1 9.2 4.5 6.1 6.1 0 0 0 19.5 14.8z"/><path d="M17.6 3.6 Q18.1 5.4 19.9 5.9 Q18.1 6.4 17.6 8.2 Q17.1 6.4 15.3 5.9 Q17.1 5.4 17.6 3.6 Z" fill="currentColor" stroke="none"/>',
				/* 主题菜单独立槽位：飘逸画笔（编辑）& 绽放星花加号（新建） */
				themeEdit: '<path d="M18.6 4.2a2.2 2.2 0 0 1 1.2 3.1l-6.4 7.4-3.6-3.6 7.4-6.4a2.2 2.2 0 0 1 1.4-.5z"/><path d="M9.8 11.1c-2.6.6-4.2 2.4-4.2 4.8 0 1.3-.8 2.4-1.8 3 1.9.8 4.6.8 6.4-.6 1.5-1.1 2.1-2.6 2.1-4.4"/>',
				themeAdd: '<path d="M12 3.2 Q13.1 8.8 18.8 10 Q13.1 11.2 12 16.8 Q10.9 11.2 5.2 10 Q10.9 8.8 12 3.2 Z" opacity="0.35"/><path d="M12 6.8v10.4M6.8 12h10.4"/>',
				/* 新增槽位：右划删除废纸篓（24x24 线稿） */
				themeDelete: '<path d="M4.5 7.2h15"/><path d="M9.4 7.2V5.2a1.4 1.4 0 0 1 1.4-1.4h2.4a1.4 1.4 0 0 1 1.4 1.4v2"/><path d="M6.8 7.2 7.8 18.6a1.8 1.8 0 0 0 1.8 1.6h4.8a1.8 1.8 0 0 0 1.8-1.6l1-11.4"/><path d="M10.4 10.6c.2 2 .2 3.8 0 5.6M13.6 10.6c-.2 2-.2 3.8 0 5.6"/>',
				/* 新增槽位：工具行右侧执行状态（手绘花体对勾+星点 / 蜡笔叉号+墨点 / 旋转折纸风车整段 SVG） */
				toolOk: '<path d="M4.8 13.4 C7.2 15.8 8.8 17.2 9.6 18 C12.4 13.8 15.6 9.8 19.4 6.2"/><path d="M18.6 14.4 Q19 15.6 20.2 16 Q19 16.4 18.6 17.6 Q18.2 16.4 17 16 Q18.2 15.6 18.6 14.4 Z" fill="currentColor" stroke="none"/>',
				toolError: '<path d="M6.2 6.4 C9.8 10 14.2 14.2 17.8 17.8"/><path d="M17.8 6.4 C14.2 10 9.8 14.2 6.2 17.8"/><circle cx="19.2" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.8" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
				toolRunning: '<svg class="ic ca-run-wheel" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12 C12 7.5 14.8 4.2 18.2 5.4 C16.4 8.6 14.6 10.6 12 12 Z" fill="currentColor" fill-opacity="0.28"/><path d="M12 12 C16.5 12 19.8 14.8 18.6 18.2 C15.4 16.4 13.4 14.6 12 12 Z" fill="currentColor" fill-opacity="0.28"/><path d="M12 12 C12 16.5 9.2 19.8 5.8 18.6 C7.6 15.4 9.4 13.4 12 12 Z" fill="currentColor" fill-opacity="0.28"/><path d="M12 12 C7.5 12 4.2 9.2 5.4 5.8 C8.6 7.6 10.6 9.4 12 12 Z" fill="currentColor" fill-opacity="0.28"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>'
			},

			/* 8 类浪漫画室工具调用图标（带独立笔身 .pen-body 与实时墨迹 .ink-line / 指针分层，运行态真正落笔绘线） */
			tool: {
				bash: '<g class="pen-body"><path d="M5.5 16.8 7.2 12 15.2 4a2.1 2.1 0 0 1 3 3l-8 8z"/><path d="M13 6.2 16 9.2"/></g><path class="ink-line" d="M4.2 20.2 Q9 18.4 13 20.2 T20.5 19.6" stroke-dasharray="18" stroke-dashoffset="0"/>',
				read: '<path d="M12 6.5C10.1 5.1 7.6 4.5 4.2 4.5v13.2c3.4 0 5.9.6 7.8 2 1.9-1.4 4.4-2 7.8-2V4.5c-3.4 0-5.9.6-7.8 2z"/><path d="M12 6.5v13.2"/><path class="page-ribbon" d="M15.2 4.6v5.8l1.4-1.3 1.4 1.3V4.6"/>',
				write: '<g class="pen-body"><path d="M18.8 3.8c-4.3.5-8.3 3.1-10.5 7.1L5.2 17.2l6.6-3.1c4-2.2 6.5-6.2 7-10.3z"/><path d="M10.8 11.8 14.1 8.5"/></g><path class="ink-line" d="M4 20.2 C7.2 18.4 9.8 21.2 13 19.6 C16 18.2 18.2 20.8 20.6 19.4" stroke-dasharray="20" stroke-dashoffset="0"/>',
				edit: '<g class="pen-body"><path d="m9.4 14.4-4.8 3.4 1.3-5L15 3.8a2 2 0 0 1 2.9 2.9z"/><path d="M12.9 5.9 17.2 10.2"/></g><path class="ink-line" d="M4.5 20.2 H15.2" stroke-width="2.2" stroke-dasharray="12" stroke-dashoffset="0"/><path class="spark-pop" d="M18.2 14.4 Q18.7 16 20.3 16.5 Q18.7 17 18.2 18.6 Q17.7 17 16.1 16.5 Q17.7 16 18.2 14.4 Z" fill="currentColor" stroke="none"/>',
				grep: '<g class="pen-body"><circle cx="10.6" cy="10.6" r="6.4"/><path d="m19.8 19.8-4.4-4.4"/></g><path class="spark-pop" d="M8.6 7.8 Q9.1 9.1 10.4 9.6 Q9.1 10.1 8.6 11.4 Q8.1 10.1 6.8 9.6 Q8.1 9.1 8.6 7.8 Z" fill="currentColor" stroke="none"/>',
				find: '<circle cx="12" cy="12" r="8.2"/><path class="compass-needle" d="M12 5.4 L13.8 10.2 L18.6 12 L13.8 13.8 L12 18.6 L10.2 13.8 L5.4 12 L10.2 10.2 Z" fill="currentColor" stroke="none"/>',
				ls: '<path d="M4.8 7h2.6l1.5-1.4L7.4 4.2H4.8z"/><path class="ink-line" d="M11 5.6h8.5" stroke-dasharray="10"/><path d="M4.8 13.4h2.6l1.5-1.4-1.5-1.4H4.8z"/><path class="ink-line" d="M11 12h8.5" stroke-dasharray="10"/><path d="M4.8 19.8h2.6l1.5-1.4-1.5-1.4H4.8z"/><path class="ink-line" d="M11 18.4h8.5" stroke-dasharray="10"/>',
				default: '<g class="pen-body"><path d="M18.6 4.2a2.2 2.2 0 0 1 1.2 3.1l-6.2 7.2-3.4-3.4 7.2-6.2a2.2 2.2 0 0 1 1.2-.7z"/><path d="M10.2 11.1c-2.6.6-4.2 2.3-4.2 4.7 0 1.3-.8 2.4-1.8 3 1.8.8 4.4.8 6.2-.5 1.5-1.1 2.2-2.7 2.2-4.5"/></g><path class="ink-line" d="M5 20.6 Q12 18.6 19.5 20.4" stroke-dasharray="16" stroke-dashoffset="0"/>'
			},

			/* 15 类绘本与画室风格文件图标 */
			file: {
				image: '<rect x="3" y="4.5" width="18" height="15" rx="3.2"/><circle cx="8.4" cy="9.2" r="1.7" fill="currentColor" stroke="none"/><path d="m4.5 17.5 4.8-4.6 3.4 3.2 2.6-2.4 4.2 3.8"/>',
				code: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9 9.5 6.5 12 9 14.5M15 9.5l2.5 2.5-2.5 2.5M12.8 8.8l-1.6 6.4"/>',
				data: '<path d="M9.2 5C7.2 5 7.4 7.8 7.4 9.3S6.8 12 5 12c1.8 0 2.4 1.2 2.4 2.7S7.2 19 9.2 19"/><path d="M14.8 5c2 0 1.8 2.8 1.8 4.3s.6 2.7 2.4 2.7c-1.8 0-2.4 1.2-2.4 2.7S16.8 19 14.8 19"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
				database: '<ellipse cx="12" cy="6.2" rx="7" ry="2.6"/><path d="M5 6.2v11.6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6.2"/><path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/><circle cx="9.2" cy="15.4" r="0.9" fill="currentColor" stroke="none"/>',
				archive: '<rect x="4" y="4.5" width="16" height="15" rx="3.2"/><path d="M4 10h16"/><path d="M10.5 7.2h3M12 10v5.5"/><circle cx="12" cy="14.8" r="1.7" fill="currentColor" stroke="none"/>',
				audio: '<circle cx="8.2" cy="17.2" r="2.6"/><path d="M10.8 17.2V6.2l7.2-1.8v9.8"/><circle cx="15.4" cy="14.2" r="2.2"/>',
				video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 5v14M17 5v14"/><path d="m10.6 9.6 4.2 2.4-4.2 2.4z" fill="currentColor" stroke="none"/>',
				word: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="m8.2 12 1.4 4.5 1.6-3.8 1.6 3.8 1.4-4.5"/>',
				sheet: '<rect x="4" y="4.5" width="16" height="15" rx="2.8"/><path d="M4 9.5h16M4 14.5h16M9.5 4.5v15M14.5 4.5v15"/>',
				slides: '<rect x="3.5" y="4" width="17" height="11.5" rx="2.6"/><path d="M12 15.5v4.5M8 20l4-4.5 4 4.5"/><path d="M7.5 11.8l2.6-2.8 2.4 2 3.2-3.4"/>',
				pdf: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><circle cx="12" cy="14.4" r="2.3" fill="currentColor" stroke="none"/>',
				text: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="M8.2 13c1.3-.7 2.5.7 3.8 0s2.5.7 3.6 0M8.2 16.4h5.6"/>',
				font: '<path d="M5.5 18.8 12 4.8l6.5 14"/><path d="M8.2 14h7.6"/><path d="M4.5 18.8h3.5M16 18.8h3.5"/>',
				exec: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3.2v2.8M12 18v2.8M3.2 12H6M18 12h2.8M5.8 5.8l2 2M16.2 16.2l2 2M18.2 5.8l-2 2M7.8 16.2l-2 2"/>',
				generic: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="M9.8 11.4a2.2 2.2 0 0 1 4.2.8c0 1.2-2 1.5-2 2.5"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/>'
			}
		},
		/* 16 / 16 独立重塑的浪漫绘画动效（云端华尔兹 / 双色孔版重影 / 星花绽放 / 挥毫画弧 / 折纸飞舞） */
		animations: {
			fabIdle: `
				#chat-fab.st-idle svg {
					animation: ca-waltz-drift 4.8s ease-in-out infinite;
				}
				@keyframes ca-waltz-drift {
					0%, 100% { transform: translate(0, 0) rotate(0deg); }
					25% { transform: translate(1.8px, -2.6px) rotate(2.5deg); }
					50% { transform: translate(0, -3.6px) rotate(0deg); }
					75% { transform: translate(-1.8px, -1.8px) rotate(-2.5deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-idle svg { animation: none; }
				}
			`,
			fabWaiting: `
				#chat-fab.st-waiting svg {
					transform-origin: 50% 18%;
					animation: ca-curtsy-sway 2.6s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
				}
				@keyframes ca-curtsy-sway {
					0%, 100% { transform: rotate(-7deg) translateY(0); }
					50% { transform: rotate(7deg) translateY(-1.5px); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-waiting svg { animation: none; }
				}
			`,
			fabThinking: `
				#chat-fab.st-thinking svg {
					filter: drop-shadow(2px 2px 0 var(--yellow)) drop-shadow(-1.5px -1px 0 var(--border));
				}
			`,
			fabGenerating: `
				#chat-fab.st-generating svg {
					animation: ca-brush-glide 1.7s cubic-bezier(0.37, 0, 0.63, 1) infinite;
				}
				@keyframes ca-brush-glide {
					0%, 100% { transform: translate(-2.2px, 0.8px) rotate(-5deg) scale(1.02, 0.98); }
					50% { transform: translate(2.2px, -1.6px) rotate(5deg) scale(0.98, 1.03); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-generating svg { animation: none; }
				}
			`,
			fabTool: `
				#chat-fab.st-tool svg {
					filter: drop-shadow(2px 2px 0 var(--green)) drop-shadow(-1.5px 1px 0 var(--border));
					animation: ca-tool-hop 1.2s ease-in-out infinite;
				}
				@keyframes ca-tool-hop {
					0%, 100% { transform: translateY(0) rotate(-3deg); }
					45% { transform: translateY(-2.8px) rotate(4deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-tool svg { animation: none; }
				}
			`,
			thinkingIcon: `
				details.thinking.streaming summary .tri {
					color: var(--accent);
					animation: ca-bf-flight 2.1s ease-in-out infinite;
				}
				details.thinking.streaming summary .tri .wing-l {
					transform-origin: 10px 11px;
					animation: ca-wing-flap-l 0.56s ease-in-out infinite;
				}
				details.thinking.streaming summary .tri .wing-r {
					transform-origin: 10px 11px;
					animation: ca-wing-flap-r 0.56s ease-in-out infinite;
				}
				details.thinking.streaming summary .tri .pollen {
					animation: ca-pollen-rise 1.4s ease-in-out infinite;
				}
				@keyframes ca-bf-flight {
					0%, 100% { transform: translate(0, 0) rotate(-4deg); }
					30% { transform: translate(1.4px, -2.2px) rotate(5deg); }
					65% { transform: translate(-1.2px, -1.4px) rotate(-6deg); }
				}
				@keyframes ca-wing-flap-l {
					0%, 100% { transform: scaleX(1) rotate(0deg); }
					50% { transform: scaleX(0.38) rotate(12deg); }
				}
				@keyframes ca-wing-flap-r {
					0%, 100% { transform: scaleX(1) rotate(0deg); }
					50% { transform: scaleX(0.38) rotate(-12deg); }
				}
				@keyframes ca-pollen-rise {
					0%, 100% { opacity: 0.25; transform: translateY(1.2px) scale(0.8); }
					50% { opacity: 1; transform: translateY(-1.8px) scale(1.25); }
				}
				@media (prefers-reduced-motion: reduce) {
					details.thinking.streaming summary .tri,
					details.thinking.streaming summary .tri .wing-l,
					details.thinking.streaming summary .tri .wing-r,
					details.thinking.streaming summary .tri .pollen { animation: none; }
				}
			`,
			thinkingLabel: `
				details.thinking.streaming summary .tlabel {
					color: var(--accent);
					font-weight: 700;
					letter-spacing: 0.04em;
					animation: ca-label-drift 2.4s ease-in-out infinite;
				}
				@keyframes ca-label-drift {
					0%, 100% { transform: translateX(0); }
					50% { transform: translateX(2px); }
				}
				@media (prefers-reduced-motion: reduce) {
					details.thinking.streaming summary .tlabel { animation: none; }
				}
			`,
			/* 破茧成蝶切换动效：未展开时显示饱满圆润的蚕茧，展开或流式思考时破茧化蝶振翅绽放 */
			thinkingToggle: `
				details.thinking summary .tri {
					transform: none;
					transition: transform 0.36s cubic-bezier(0.34, 1.56, 0.64, 1), color 0.22s ease;
				}
				details.thinking summary .tri .cocoon,
				details.thinking summary .tri .butterfly {
					transform-origin: 10px 11px;
					transition: opacity 0.28s ease, transform 0.42s cubic-bezier(0.34, 1.56, 0.64, 1);
				}
				details.thinking summary .tri .wing-l,
				details.thinking summary .tri .wing-r {
					transform-origin: 10px 11px;
					transition: transform 0.42s cubic-bezier(0.34, 1.56, 0.64, 1), fill-opacity 0.25s ease;
				}
				details.thinking summary .tri .pollen {
					opacity: 0;
					transform: translateY(2px) scale(0.5);
					transition: opacity 0.3s ease, transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
				}
				/* 未展开且非流式：饱满温暖的丝绒蚕茧，蝴蝶隐于茧中 */
				details.thinking:not([open]):not(.streaming) summary .tri .cocoon {
					opacity: 1;
					transform: scale(1);
				}
				details.thinking:not([open]):not(.streaming) summary .tri .butterfly {
					opacity: 0;
					transform: scale(0.35);
				}
				/* 展开或流式思考：蚕茧消融，蝴蝶破茧而出、双翅舒展、花粉轻扬 */
				details.thinking[open] summary .tri,
				details.thinking.streaming summary .tri {
					transform: translateY(-1px) scale(1.08);
					color: var(--accent);
				}
				details.thinking[open] summary .tri .cocoon,
				details.thinking.streaming summary .tri .cocoon {
					opacity: 0;
					transform: scale(1.28);
				}
				details.thinking[open] summary .tri .butterfly,
				details.thinking.streaming summary .tri .butterfly {
					opacity: 1;
					transform: scale(1);
				}
				details.thinking[open] summary .tri .wing-l {
					transform: scaleX(1.06) rotate(-8deg);
					fill-opacity: 0.4;
				}
				details.thinking[open] summary .tri .wing-r {
					transform: scaleX(1.06) rotate(8deg);
					fill-opacity: 0.4;
				}
				details.thinking[open] summary .tri .pollen {
					opacity: 0.95;
					transform: translateY(-1.2px) scale(1.15);
				}
				@media (prefers-reduced-motion: reduce) {
					details.thinking summary .tri,
					details.thinking summary .tri .cocoon,
					details.thinking summary .tri .butterfly,
					details.thinking summary .tri .wing-l,
					details.thinking summary .tri .wing-r,
					details.thinking summary .tri .pollen { transition: none; }
				}
			`,
			/* 工具执行不再左右摇摆！笔尖沿纸面从左向右连笔运笔，下方墨迹实时一笔绘出，提笔回锋再写 */
			toolIconRunning: `
				details.tool-exec.running summary .ic {
					color: var(--accent);
					overflow: visible;
				}
				details.tool-exec.running summary .ic .pen-body {
					transform-origin: 6px 17px;
					animation: ca-cursive-write 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite;
				}
				details.tool-exec.running summary .ic .ink-line {
					animation: ca-ink-draw 1.35s ease-in-out infinite;
				}
				details.tool-exec.running summary .ic .compass-needle {
					transform-origin: 12px 12px;
					animation: ca-compass-seek 1.8s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
				}
				details.tool-exec.running summary .ic .page-ribbon {
					transform-origin: 16.6px 4.6px;
					animation: ca-ribbon-sway 1.2s ease-in-out infinite;
				}
				details.tool-exec.running summary .ic .spark-pop {
					transform-origin: center;
					animation: ca-spark-twinkle 0.9s ease-in-out infinite;
				}
				@keyframes ca-cursive-write {
					0%   { transform: translate(-2.6px, 0.4px) rotate(-6deg); }
					18%  { transform: translate(-0.8px, -1.6px) rotate(-2deg); }
					38%  { transform: translate(1.2px, 0.8px) rotate(3deg); }
					58%  { transform: translate(3.2px, -1.2px) rotate(6deg); }
					74%  { transform: translate(4.4px, -3.2px) rotate(-10deg); }
					88%  { transform: translate(-1.6px, -2.6px) rotate(-12deg); }
					100% { transform: translate(-2.6px, 0.4px) rotate(-6deg); }
				}
				@keyframes ca-ink-draw {
					0%   { stroke-dashoffset: 20; opacity: 0.25; }
					62%  { stroke-dashoffset: 0; opacity: 1; }
					82%  { stroke-dashoffset: 0; opacity: 0.9; }
					100% { stroke-dashoffset: -20; opacity: 0.2; }
				}
				@keyframes ca-compass-seek {
					0% { transform: rotate(0deg); }
					40% { transform: rotate(195deg); }
					70% { transform: rotate(150deg); }
					100% { transform: rotate(360deg); }
				}
				@keyframes ca-ribbon-sway {
					0%, 100% { transform: rotate(0deg); }
					50% { transform: rotate(14deg) scaleY(1.08); }
				}
				@keyframes ca-spark-twinkle {
					0%, 100% { transform: scale(0.7); opacity: 0.45; }
					50% { transform: scale(1.25); opacity: 1; }
				}
				@media (prefers-reduced-motion: reduce) {
					details.tool-exec.running summary .ic .pen-body,
					details.tool-exec.running summary .ic .ink-line,
					details.tool-exec.running summary .ic .compass-needle,
					details.tool-exec.running summary .ic .page-ribbon,
					details.tool-exec.running summary .ic .spark-pop { animation: none; }
				}
			`,
			toolIconDone: `
				details.tool-exec.ok summary .ic {
					color: var(--green);
					animation: ca-stamp-pop 0.34s cubic-bezier(0.34, 1.56, 0.64, 1) 1;
				}
				details.tool-exec.error summary .ic {
					color: var(--red);
					animation: ca-stamp-pop 0.34s cubic-bezier(0.34, 1.56, 0.64, 1) 1;
				}
				@keyframes ca-stamp-pop {
					0% { transform: scale(0.7) rotate(-14deg); }
					65% { transform: scale(1.18) rotate(5deg); }
					100% { transform: scale(1) rotate(0deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					details.tool-exec.ok summary .ic,
					details.tool-exec.error summary .ic { animation: none; }
				}
			`,
			toolPulse: `
				.status .ca-run-wheel {
					transform-origin: center;
					animation: ca-pinwheel-spin 1.35s linear infinite;
				}
				.status .pulse, .tm-item.running .st {
					border-radius: 35% 65% 60% 40% / 45% 40% 60% 55%;
					animation: ca-drop-bloom 1.35s ease-in-out infinite;
				}
				@keyframes ca-pinwheel-spin {
					to { transform: rotate(360deg); }
				}
				@keyframes ca-drop-bloom {
					0%, 100% { transform: scale(0.84) rotate(0deg); }
					50% { transform: scale(1.26) rotate(180deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					.status .ca-run-wheel, .status .pulse, .tm-item.running .st { animation: none; }
				}
			`,
			compactBusy: `
				#btn-compact.busy svg .c-tl { animation: ca-origami-tl 1.1s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
				#btn-compact.busy svg .c-tr { animation: ca-origami-tr 1.1s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
				#btn-compact.busy svg .c-br { animation: ca-origami-br 1.1s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
				#btn-compact.busy svg .c-bl { animation: ca-origami-bl 1.1s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
				@keyframes ca-origami-tl { 0%,100%{transform:translate(0,0)} 50%{transform:translate(2.2px,2.2px)} }
				@keyframes ca-origami-tr { 0%,100%{transform:translate(0,0)} 50%{transform:translate(-2.2px,2.2px)} }
				@keyframes ca-origami-br { 0%,100%{transform:translate(0,0)} 50%{transform:translate(-2.2px,-2.2px)} }
				@keyframes ca-origami-bl { 0%,100%{transform:translate(0,0)} 50%{transform:translate(2.2px,-2.2px)} }
				@media (prefers-reduced-motion: reduce) {
					#btn-compact.busy svg path { animation: none; }
				}
			`,
			effortTransition: `
				.effort > svg {
					transition: opacity 0.2s ease, transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
					transform: translateY(4px) scale(0.78) rotate(-12deg);
				}
				.effort > svg.on {
					transform: translateY(0) scale(1) rotate(0deg);
				}
				@media (prefers-reduced-motion: reduce) {
					.effort > svg { transition: none; transform: none; }
				}
			`,
			permTransition: `
				.perm-ic > svg {
					transition: opacity 0.2s ease, transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1);
					transform: scale(0.72) rotate(-18deg);
				}
				.perm-ic > svg.on {
					transform: scale(1) rotate(0deg);
				}
				@media (prefers-reduced-motion: reduce) {
					.perm-ic > svg { transition: none; transform: none; }
				}
			`,
			sendReady: `
				#btn-send.ready svg {
					transform: translate(1px, -1.5px) rotate(-12deg) scale(1.1);
					transition: transform 0.26s cubic-bezier(0.34, 1.56, 0.64, 1);
				}
				@media (prefers-reduced-motion: reduce) {
					#btn-send.ready svg { transition: none; transform: none; }
				}
			`,
			fabClick: `
				#chat-fab.pi-tap svg {
					animation: ca-ribbon-spin 0.46s cubic-bezier(0.34, 1.56, 0.64, 1) 1;
				}
				@keyframes ca-ribbon-spin {
					0%   { transform: scale(1) rotate(0deg); }
					28%  { transform: scale(1.24, 0.78) rotate(-14deg); }
					62%  { transform: scale(0.92, 1.14) rotate(12deg); }
					100% { transform: scale(1) rotate(0deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.pi-tap svg { animation: none; }
				}
			`
		},
		piMotion: {
			/* 丝滑梦幻的水彩华尔兹弹性阻尼（摆脱传统机械缩放） */
			damp: 8.5,
			states: {
				/* 华尔兹起舞：双频黄金节拍舒展 + 指挥棒式优雅倾仰 + 笔锋蘸墨呼吸 */
				thinking: (t) => {
					const w1 = Math.sin(t * 2.7);
					const w2 = Math.cos(t * 4.3);
					return {
						sx: 1 + w1 * 0.13 + w2 * 0.04,
						sy: 1 - w1 * 0.10 + Math.sin(t * 5.4) * 0.04,
						rot: Math.sin(t * 2.1) * 0.17,
						lw: 4.4 + (0.5 + 0.5 * w1) * 1.1,
						spark: 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(t * 3.8))
					};
				},
				/* 挥毫落墨：三拍绘画运笔（落笔压锋 → 舒展滑行 → 提笔飞白） */
				tool: (t) => {
					const beat = Math.sin(t * 5.6);
					const lift = Math.cos(t * 2.8);
					return {
						sx: 1 + beat * 0.10,
						sy: 1 - beat * 0.09,
						rot: beat * 0.24 + lift * 0.06,
						lw: 4.1 + (0.5 + 0.5 * lift) * 1.5,
						spark: 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 5.6), 2)
					};
				},
				/* 水彩涟漪：柔和抒情钟摆 + 笔锋晕染 */
				loading: (t) => {
					const r = Math.sin(t * 3.4);
					return {
						sx: 1 + r * 0.09,
						sy: 1 - r * 0.08,
						rot: Math.cos(t * 2.4) * 0.14,
						lw: 4.5 + Math.sin(t * 4.2) * 1.15,
						spark: 0.4 + 0.35 * Math.sin(t * 4.2)
					};
				}
			},
			/* 点击触发浪漫旋转飞墨弹跳 */
			onClick: () => ({ sx: 1.30, sy: 0.72, rot: -0.28, lw: 6.0, spark: 1.0 })
		},
		css: `
			/* 漫彩画室 · 浪漫手绘版：水彩晕染底纸 + 孔版网点 + 彩虹笔触彩带 + 双色重影漫画框 */
			[data-theme-plugin="${ID}"] body {
				letter-spacing: 0.012em;
			}
			/* 轻柔水彩角落晕染 + 细腻孔版印刷网点（零外链、不遮挡文字与交互） */
			[data-theme-plugin="${ID}"] #screen-chat::before {
				content: "";
				position: fixed;
				inset: 0;
				pointer-events: none;
				z-index: 0;
				background-image:
					radial-gradient(circle at 12% 14%, var(--accent-soft) 0%, transparent 42%),
					radial-gradient(circle at 88% 82%, var(--yellow-soft) 0%, transparent 45%),
					radial-gradient(circle at 84% 20%, var(--green-soft) 0%, transparent 38%),
					radial-gradient(var(--border) 0.85px, transparent 0.85px);
				background-size: 100% 100%, 100% 100%, 100% 100%, 20px 20px;
				opacity: 0.42;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] #screen-chat::before {
				opacity: 0.56;
			}
			/* 顶栏：浪漫画室手账顶栏 + 四色水彩渐变丝带 */
			[data-theme-plugin="${ID}"] .topbar.chat-top {
				background: var(--surface-2);
				border-bottom: 2px solid var(--border);
				position: relative;
			}
			[data-theme-plugin="${ID}"] .topbar.chat-top::after {
				content: "";
				position: absolute;
				left: 0;
				right: 0;
				bottom: -2px;
				height: 3.5px;
				pointer-events: none;
				background: linear-gradient(
					90deg,
					var(--accent) 0%,
					var(--pi-spark) 34%,
					var(--green) 68%,
					var(--accent-strong) 100%
				);
			}
			[data-theme-plugin="${ID}"] .chat-title {
				font-weight: 800;
				letter-spacing: 0.025em;
			}
			/* 上下文进度条：流动水彩彩虹笔触条 */
			[data-theme-plugin="${ID}"] .ctx-bar {
				height: 6.5px;
				border-radius: 999px;
				border: 1.5px solid var(--border);
				background: var(--surface-0);
				overflow: hidden;
			}
			[data-theme-plugin="${ID}"] .ctx-fill {
				border-radius: inherit;
				background: linear-gradient(90deg, var(--accent), var(--pi-spark), var(--green));
			}
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-fill {
				background: linear-gradient(90deg, var(--yellow), var(--pi-spark));
			}
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-fill {
				background: linear-gradient(90deg, var(--red), var(--accent-strong));
			}
			[data-theme-plugin="${ID}"] .ctx-label {
				font-weight: 700;
				color: var(--accent);
			}
			/* 用户消息：浪漫手账贴纸对白框 + 双层孔版柔和硬影 */
			[data-theme-plugin="${ID}"] .msg-user {
				background: var(--user-bg);
				border: 1.5px solid var(--border);
				border-left: 4px solid var(--accent);
				box-shadow: 3px 3px 0 var(--accent-soft), 4px 4px 0 var(--border);
			}
			/* 助手引用块、行内代码、表格与分割线 */
			[data-theme-plugin="${ID}"] .md blockquote {
				background: var(--yellow-bg);
				border: 1.5px dashed var(--border);
				border-left: 4px solid var(--yellow);
				border-radius: var(--radius-sm);
			}
			[data-theme-plugin="${ID}"] .md code {
				background: var(--accent-bg);
				color: var(--accent);
				border: 1px solid var(--accent-soft);
				font-weight: 600;
			}
			[data-theme-plugin="${ID}"] .md hr {
				border: none;
				border-top: 1.5px dashed var(--border);
			}
			[data-theme-plugin="${ID}"] .md table {
				border-collapse: separate;
				border-spacing: 0;
				border: 1.5px solid var(--border);
				border-radius: var(--radius-sm);
				overflow: hidden;
				box-shadow: 3px 3px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .md th {
				background: var(--surface-2);
				color: var(--accent);
				border-bottom: 1.5px solid var(--border);
				font-weight: 800;
			}
			[data-theme-plugin="${ID}"] .md td {
				border-bottom: 1px dashed var(--border);
			}
			/* 代码块：画室画框装帧 + 纸胶带风顶栏 */
			[data-theme-plugin="${ID}"] .codeblock {
				border: 1.5px solid var(--border);
				box-shadow: 3px 3px 0 var(--accent-soft), 4px 4px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .codeblock-head {
				background: linear-gradient(90deg, var(--accent-bg), var(--surface-2));
				border-bottom: 1.5px dashed var(--border);
				color: var(--accent);
				font-weight: 700;
				letter-spacing: 0.04em;
			}
			/* 附件卡片、排队横幅与持久终端条 */
			[data-theme-plugin="${ID}"] .file-card,
			[data-theme-plugin="${ID}"] .attach-item {
				background: var(--surface-2);
				border: 1.5px solid var(--border);
				box-shadow: 2.5px 2.5px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .queue-banner,
			[data-theme-plugin="${ID}"] .shell-bar {
				background: var(--surface-2);
				border-bottom: 1.5px dashed var(--border);
			}
			/* 思考块 & 工具卡：水彩铅笔虚线边栏 */
			[data-theme-plugin="${ID}"] details.thinking summary .tlabel,
			[data-theme-plugin="${ID}"] .tool-label {
				font-weight: 700;
			}
			[data-theme-plugin="${ID}"] details.thinking .thinking-body {
				border-left: 2.5px dotted var(--accent);
			}
			[data-theme-plugin="${ID}"] .tool-body {
				border-left: 2.5px solid var(--green);
			}
			/* 底部输入区：画室调色台底栏（严格遵守去气泡化，图标按钮无外框底色） */
			[data-theme-plugin="${ID}"] .composer {
				background: var(--surface-2);
				border-top: 2px solid var(--border);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea {
				border: 1.5px solid var(--border);
				background: var(--surface-0);
			}
			[data-theme-plugin="${ID}"] .composer-main textarea:focus {
				border-color: var(--border-hover);
			}
			/* 弹层与菜单抽屉：浪漫绘本卡片双层墨影 */
			[data-theme-plugin="${ID}"] .ct-pop,
			[data-theme-plugin="${ID}"] .pending-dialog,
			[data-theme-plugin="${ID}"] .menu-panel {
				border: 1.5px solid var(--border);
				box-shadow: 4px 4px 0 var(--accent-soft), 5px 5px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .menu-handle {
				width: 48px;
				height: 4px;
				background: linear-gradient(90deg, var(--accent), var(--pi-spark), var(--green));
			}
			/* 思考强度滑块：柔和彩条滑槽与圆润颜料滴滑块 */
			[data-theme-plugin="${ID}"] .tsl-track {
				background: var(--surface-0);
				border: 1.5px solid var(--border);
			}
			[data-theme-plugin="${ID}"] .tsl-thumb {
				background: var(--accent);
				border: 2px solid var(--surface-2);
				box-shadow: 0 2px 0 var(--border);
			}
			/* 长工具输出展开按钮（无底色无边框，贴合手账质感） */
			[data-theme-plugin="${ID}"] .expand-btn {
				font-weight: 700;
				letter-spacing: 0.02em;
			}
			/* 所有悬停严格限定在支持 hover 的设备上 */
			@media (hover: hover) {
				[data-theme-plugin="${ID}"] .expand-btn:hover {
					color: var(--accent);
				}
				[data-theme-plugin="${ID}"] .theme-tile:hover {
					border-color: var(--accent);
				}
				[data-theme-plugin="${ID}"] .codeblock:hover,
				[data-theme-plugin="${ID}"] .file-card:hover {
					border-color: var(--border-hover);
				}
			}
		`
	};

	const engine = window.PiThemeEngine;
	if (!engine) return;
	const result = engine.validate(plugin);
	if (!result.valid) throw new Error(result.errors.join("\n"));
	engine.register(plugin);
})();