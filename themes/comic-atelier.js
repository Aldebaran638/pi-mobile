// 漫彩画室（Comic Atelier · 独立版画手绘版）— π Mobile 艺术漫画与绘画主题插件
// 彻底摆脱 π 字母与固有动作束缚：以「蘸水笔尖×泼墨弧环」为多态艺术徽标，中性文艺版画配色（柿红×钴蓝×松石×暖棉纸/深岩灰）。
(() => {
	const ID = "comic-atelier";

	// 7 档水彩颜料盒思考强度图标（24x24）：6 颗圆润颜料槽逐颗注满，满载绽放八向放射墨线
	const buildPaletteEffort = (filled, maxAura) => {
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
			'<rect x="2.6" y="5.6" width="15.2" height="12.8" rx="3.8" stroke-width="1.6"/>' +
			'<path d="M17.8 9.2c1.9 0 3.2 1.2 3.2 2.8s-1.3 2.8-3.2 2.8" stroke-width="1.5"/>' +
			circles
		);
	};

	const plugin = {
		id: ID,
		name: "漫彩画室",
		swatch: "#ff7849",
		tokens: {
			common: {
				// 滚动条：圆头马克笔笔触，悬停转柿橘主色
				"--scrollbar-size": "12px",
				"--scrollbar-gap": "3px",
				"--scrollbar-radius": "999px",
				"--scrollbar-thumb-hover": "var(--accent)",
				"--scrollbar-track": "transparent",

				"--radius-sm": "7px",
				"--radius": "12px",
				"--radius-md": "16px",
				"--radius-lg": "20px",
				"--radius-pill": "999px"
			},
			dark: {
				// 滚动条滑块：主色的低透明度版，悬停再转实心主色
				"--scrollbar-thumb": "rgba(255, 120, 73, 0.35)",
				/* 午夜版画室：中性深岩灰画桌 + 柿橘马克笔主色 + 松石青微光 + 姜黄蜡笔光标 */
				"--accent": "#ff7849",
				"--accent-strong": "#f25c2a",
				"--pi-spark": "#38d9c0",
				"--accent-bg": "#332018",
				"--accent-ink": "#180d08",
				"--accent-soft": "rgba(255, 120, 73, 0.19)",
				"--caret": "#f6c445",
				/* 4 档中性深岩灰表面层级 */
				"--surface-0": "#12151c",
				"--surface-1": "#1a1e28",
				"--surface-2": "#232836",
				"--surface-3": "#2e3547",
				"--user-bg": "#1d2734",
				"--code-bg": "#0d1016",
				"--border": "#3b4459",
				"--border-hover": "#ff7849",
				"--text": "#f5f2eb",
				"--muted": "#9ea7b8",
				/* 多彩画材功能语义色（松石绿 / 朱砂红 / 姜黄蜡笔） */
				"--green": "#38d9a9",
				"--red": "#ff5a52",
				"--yellow": "#f6c445",
				"--green-bg": "#122d27",
				"--red-bg": "#361918",
				"--yellow-bg": "#332912",
				"--red-ink": "#ffb8b3",
				"--green-soft": "rgba(56, 217, 169, 0.16)",
				"--yellow-soft": "rgba(246, 196, 69, 0.18)"
			},
			light: {
				"--scrollbar-thumb": "rgba(194, 62, 19, 0.32)",
				/* 晨光画册：原浆暖白棉纸 + 柿红朱砂主色 + 钴蓝墨滴微光 + 炭墨线条 */
				"--accent": "#c23e13",
				"--accent-strong": "#9e300c",
				"--pi-spark": "#2563eb",
				"--accent-bg": "#fceae2",
				"--accent-ink": "#fffdf9",
				"--accent-soft": "rgba(217, 78, 31, 0.13)",
				"--caret": "#c23e13",
				/* 4 档温暖棉纸表面层级 */
				"--surface-0": "#faf6ee",
				"--surface-1": "#f2eadc",
				"--surface-2": "#fffdf9",
				"--surface-3": "#e5dac7",
				"--user-bg": "#edf2ea",
				"--code-bg": "#f4ede0",
				"--border": "#c4b9a6",
				"--border-hover": "#c23e13",
				"--text": "#1c2026",
				"--muted": "#56606e",
				/* 日间高对比度版画语义色（WCAG AA+） */
				"--green": "#0b755a",
				"--red": "#c42828",
				"--yellow": "#9a6300",
				"--green-bg": "#ddf4ec",
				"--red-bg": "#fbe5e5",
				"--yellow-bg": "#fbf0cf",
				"--red-ink": "#961c1c",
				"--green-soft": "rgba(14, 133, 103, 0.13)",
				"--yellow-soft": "rgba(154, 99, 0, 0.14)"
			}
		},
		icons: {
			/* 彻底告别 π 字母：分层「斜跃蘸水钢笔尖 × 泼墨飞白圆弧 × 飞溅墨滴」多态徽标（48x48） */
			pi:
				'<path class="ca-arc" data-pi-stroke="1" d="M11.5 34.5 C6.5 26 9.5 13 19.5 9.2 C29.2 5.6 39.2 11.4 40.6 21.4 C41.8 29.8 36 37.8 27.6 39.6" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="98" stroke-dashoffset="0" opacity="0.88"/>' +
				'<g class="ca-nib">' +
					'<path d="M16.5 31.5 L20.8 18.6 L33.8 14.2 L29.4 27.2 Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" data-fixed-stroke="1"/>' +
					'<path d="M33.8 14.2 L24.6 23.4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" data-fixed-stroke="1"/>' +
					'<circle cx="23.4" cy="24.6" r="2.1" fill="currentColor" stroke="none"/>' +
					'<path d="M14.2 33.8 L17.6 30.4" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" data-fixed-stroke="1"/>' +
				'</g>' +
				'<circle class="ca-drop ca-drop-1" cx="38.2" cy="9.6" r="2.3" fill="currentColor" stroke="none" opacity="0.9"/>' +
				'<circle class="ca-drop ca-drop-2" cx="10.2" cy="14.2" r="1.6" fill="currentColor" stroke="none" opacity="0.62"/>' +
				'<circle class="ca-drop ca-drop-3" cx="21.4" cy="40.8" r="1.4" fill="currentColor" stroke="none" opacity="0.56"/>' +
				'<path class="ca-spark-star" d="M35.5 34.2 L37.2 37.6 L40.6 39.2 L37.2 40.8 L35.5 44.2 L33.8 40.8 L30.4 39.2 L33.8 37.6 Z" fill="currentColor" stroke="none" opacity="0.78"/>',

			/* 破茧成蝶思考图标（20x20）：收起为饱满手绘蚕茧，展开破茧化为版画风折纸蝴蝶，流式思考翩飞 */
			thinking:
				'<g class="cocoon" opacity="0">' +
					'<path d="M10 2.8v2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
					'<ellipse cx="10" cy="11.2" rx="4.6" ry="6.1" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.45"/>' +
					'<path d="M6.2 8.8 Q10 10.4 13.8 8.8 M5.7 11.6 Q10 13.2 14.3 11.6 M6.6 14.4 Q10 15.6 13.4 14.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity="0.72"/>' +
				'</g>' +
				'<g class="butterfly">' +
					'<path class="wing-l" d="M9.6 10.6 C6.8 6.2 2.2 5.4 2.2 9.2 C2.2 11.6 5.2 12.2 7.4 11.8 C4.6 12.8 3.6 15.6 5.8 16.6 C7.6 17.4 9.2 14.8 9.6 12.6 Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
					'<path class="wing-r" d="M10.4 10.6 C13.2 6.2 17.8 5.4 17.8 9.2 C17.8 11.6 14.8 12.2 12.6 11.8 C15.4 12.8 16.4 15.6 14.2 16.6 C12.4 17.4 10.8 14.8 10.4 12.6 Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
					'<path class="bf-body" d="M10 6.8v7.6M10 7.2 C9 5.4 8 4.8 7.2 4.6 M10 7.2 C11 5.4 12 4.8 12.8 4.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
					'<circle class="pollen p1" cx="5.2" cy="3.6" r="0.95" fill="currentColor" stroke="none"/>' +
					'<circle class="pollen p2" cx="14.8" cy="3.6" r="0.95" fill="currentColor" stroke="none"/>' +
				'</g>',

			/* 指令三态：钢笔速写线 / 漫画大叹号+冲击线 / 双笔触跳动叹号 */
			bang: {
				m0: '<path d="M4.5 16.5 13.8 7.2a1.8 1.8 0 0 1 2.5 2.5L7 19l-3.2.7z"/><path d="M12.2 8.8 14.7 11.3"/><path d="M12.5 18.5h7"/>',
				m1: '<path d="M11.6 4.2 C13.2 4 13.6 9.5 12.6 14.2 H10.8 C10.4 9.5 10.6 4.4 11.6 4.2 Z" fill="currentColor" stroke="none"/><circle cx="11.7" cy="18.2" r="2.1" fill="currentColor" stroke="none"/><path d="M16.8 6.4 19.2 4.8M17.4 10.6h2.4" stroke-width="1.7" opacity="0.78"/>',
				m2: '<path d="M8.2 4.6 C9.5 4.4 9.8 9.2 9 13.6 H7.4 C7.1 9.2 7.3 4.8 8.2 4.6 Z" fill="currentColor" stroke="none"/><circle cx="8.2" cy="17.8" r="1.8" fill="currentColor" stroke="none"/><path d="M15.4 4.2 C16.8 4 17.2 8.8 16.2 13.4 H14.6 C14.3 8.8 14.5 4.4 15.4 4.2 Z" fill="currentColor" stroke="none"/><circle cx="15.4" cy="17.8" r="1.8" fill="currentColor" stroke="none"/>'
			},

			/* 输入区画材操作图标 */
			refresh: '<path d="M19.4 10.8A7.6 7.6 0 1 0 17.8 16.8"/><path d="M19.8 4.8v6h-6"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
			compact: '<path class="c-tl" d="M9.4 4.4v3.2a1.8 1.8 0 0 1-1.8 1.8H4.4"/><path class="c-tr" d="M19.6 9.4h-3.2a1.8 1.8 0 0 1-1.8-1.8V4.4"/><path class="c-br" d="M14.6 19.6v-3.2a1.8 1.8 0 0 1 1.8-1.8h3.2"/><path class="c-bl" d="M4.4 14.6h3.2a1.8 1.8 0 0 1 1.8 1.8v3.2"/><path d="M12 9.8 L14.2 12 L12 14.2 L9.8 12 Z" fill="currentColor" stroke="none"/>',
			steer: '<path d="M13.6 2.8 5.2 13h5.6l-1.3 8.2L18.8 11h-5.6z"/><path d="M4.2 6.5h3.2M16.8 17.5h3" stroke-width="1.6" opacity="0.72"/>',
			queue: '<rect x="3.4" y="4.2" width="11.2" height="5.2" rx="1.8"/><rect x="3.4" y="11.4" width="11.2" height="5.2" rx="1.8"/><path d="M5.5 19.4h7.2"/><path d="M17.8 12.8v6.8M14.4 16.2h6.8"/>',
			send: '<path d="M20.4 3.8 3.6 10.4l6.4 2.8 2.8 6.4z"/><path d="M20.4 3.8 10 13.2"/><path d="M4.2 19.2c1.4-1.2 2.8-1.2 4-.4" opacity="0.65"/>',
			stop: '<path d="M6.4 14.8 13.6 7.6a2.4 2.4 0 0 1 3.4 0l2.2 2.2a2.4 2.4 0 0 1 0 3.4L12.6 19.8H7.8l-1.4-1.4a2.5 2.5 0 0 1 0-3.6z" fill="currentColor" stroke="none"/><path d="M10.2 11l4.8 4.8" stroke="var(--surface-0)" stroke-width="1.8"/><circle cx="17.8" cy="19.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="20.4" cy="17.8" r="0.8" fill="currentColor" stroke="none"/>',
			terminal: '<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="3.4"/><path d="m7.2 9.6 3.6 2.6-3.6 2.6"/><path d="M12.6 15h4.2"/>',
			perm: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/>',
			permModes: {
				strict: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/><rect x="9.1" y="10.8" width="5.8" height="4.5" rx="1.2"/><path d="M10.4 10.8V9.2a1.6 1.6 0 0 1 3.2 0v1.6"/>',
				ask: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z"/><path d="M10.1 9.5a2 2 0 0 1 3.7.7c0 1.2-1.8 1.5-1.8 2.4"/><circle cx="12" cy="15.4" r="1.05" fill="currentColor" stroke="none"/>',
				allow: '<path d="M12 2.8c3 2.2 5.4 2.6 7 3v5.4c0 4.6-3 8.1-7 9.6-4-1.5-7-5-7-9.6V5.8c1.6-.4 4-.8 7-3z" opacity="0.46"/><path d="M13.1 7.2 9.1 12.6h2.9l-.9 4.5 4-5.4h-2.9z"/>'
			},
			model: '<path d="M12 3.4a8.6 8.6 0 1 0 0 17.2c1.6 0 2.5-.9 2.5-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.4.9-.6 1.6-.6h1.6A3.9 3.9 0 0 0 21 11.2C21 6.9 17 3.4 12 3.4z"/><circle cx="8.2" cy="10.2" r="1.25" fill="currentColor" stroke="none"/><circle cx="11.8" cy="7.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.7" cy="9.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="8.8" cy="14.4" r="1.25" fill="currentColor" stroke="none"/>',

			/* 7 档水彩调色盒 */
			effort: [
				buildPaletteEffort(0, false),
				buildPaletteEffort(1, false),
				buildPaletteEffort(2, false),
				buildPaletteEffort(3, false),
				buildPaletteEffort(4, false),
				buildPaletteEffort(5, false),
				buildPaletteEffort(6, true)
			],

			/* 18 个通用 UI 图标（含新版 themeDelete / toolOk / toolError / toolRunning） */
			ui: {
				// 侧栏应用图标：comic-atelier 风格的九个入口
				lab: '<path d="M9.2 3.9c1.5.2 3.1-.2 4.8.1M10.4 4.2c-.2 1.9.1 3.7-.2 5.2-1.7 2.4-4.7 4.6-4.6 7.4.1 2 1.7 3.2 3.6 3.1M14.8 4.1c.2 1.7-.1 3.4.3 5.2 1.5 2.3 4.1 4.5 4.2 7.2 0 2-1.5 3.4-3.8 3.4-3.1.2-6.1-.2-8.8.1"/><path d="M8.2 14.7c2.2 1.1 4.6-.9 7.3.4"/><circle cx="10.5" cy="17.1" r="1" fill="currentColor" stroke="none"/><circle cx="14.2" cy="16.4" r=".7" fill="currentColor" stroke="none"/><path d="M19.4 4.2c.6.2.9.7 1 1.4" stroke-width="1.3" opacity=".65"/>',
				cockpit: '<path d="M4.4 17.1c-.4-4 1.8-7.8 5.4-9.5 3.4-1.6 7.5-.8 9.8 2.2 1 1.3 1.5 2.9 1.6 4.5"/><path d="M12.1 16.8c1.7-2.5 3.5-4.8 5.6-6.9"/><circle cx="12" cy="17" r="1.5" fill="currentColor" stroke="none"/><path d="M5.3 20.2c4.3-1 8.9-1.1 13.5.2" stroke-width="1.5"/><circle cx="18.9" cy="6.4" r=".8" fill="currentColor" stroke="none" opacity=".65"/>',
				container: '<path d="M12 3.5c2.8 1.4 5.6 2.7 8.4 3.8-.2 2.7.2 5.3-.1 8-2.7 1.7-5.5 3.5-8.3 5.2-2.9-1.7-5.7-3.4-8.4-5.1-.2-2.7.2-5.4-.1-8.1 2.8-1.2 5.7-2.5 8.5-3.8z"/><path d="M4.2 8.3c2.6 1.2 5.2 2.6 7.8 4.1 2.7-1.4 5.3-2.8 7.9-4M12.1 12.4c.1 2.5-.2 5.1.1 7.6"/><path d="M14.2 15.1c1.3-.2 2.4.2 3.4 1" stroke-width="1.3" opacity=".55"/>',
				usage: '<path d="M4.8 20.1c4.7-.7 9.6-.6 14.4-.1" stroke-width="1.6"/><path d="M5.2 18.5V14c0-.8.5-1.2 1.3-1.2s1.3.4 1.3 1.2v4.5M10.5 18.5V9.2c0-.8.5-1.2 1.3-1.2s1.3.4 1.3 1.2v9.3M15.8 18.5V5.7c0-.8.5-1.2 1.3-1.2s1.3.4 1.3 1.2v12.8"/><path d="M4.9 10.2c.7-.4 1.4-.3 2 .1M10.2 5.5c.7-.4 1.4-.3 2 .1M15.5 3.1c.7-.4 1.4-.3 2 .1" stroke-width="1.25" opacity=".55"/>',
				sources: '<path d="M6.3 5.1c3.8-.4 7.7-.5 11.6-.1.3 2.8.3 5.8.1 8.8-3.3.2-6.7.2-10 .1"/><path d="M5.1 8.4c3.9-.5 7.9-.5 11.9-.1.4 3.2.4 6.5.1 9.8-3.8.3-7.7.3-11.6.1-.5-3.2-.6-6.5-.4-9.8z"/><path d="M8.3 12.1c1.6-.3 3.2-.3 4.8 0M8.2 15.1c1.2-.2 2.4-.2 3.6 0" stroke-width="1.45"/><path d="M17.7 17.9c1.5.3 2.7 1 3.5 2" opacity=".55"/>',
				skills: '<path d="M11.7 3.8c.7 3.3 1.8 4.7 5.1 5.4-3.3.8-4.5 2.2-5.2 5.5-.8-3.2-1.9-4.7-5.2-5.4 3.4-.8 4.5-2.2 5.3-5.5z"/><path d="M16.8 14.5c.2 1.9 1.1 2.8 3 3-.7.2-1.3.5-1.8 1M9.8 15.4c1.7 1.1 3 2.6 3.9 4.5" stroke-width="1.5" stroke-linecap="round"/><circle cx="6.1" cy="19.2" r="1.2" fill="currentColor" stroke="none"/><circle cx="18.2" cy="7.1" r=".85" fill="currentColor" stroke="none" opacity=".7"/>',
				requests: '<path d="M3.6 12.4c1.7.2 3.4.1 5-.2.6-1.8 1.2-3.7 1.8-5.5.9 3.3 1.7 6.7 2.6 10 .8-2.2 1.6-4.5 2.5-6.7 1.2.2 2.4.6 3.6 1.1"/><circle cx="17.9" cy="12.3" r="1.3" fill="currentColor" stroke="none"/><path d="M5 17.7c3 .6 6.1.7 9.1.3M8 20c2-.2 4-.2 6-.1" stroke-width="1.25" opacity=".55"/>',
				feedback: '<path d="M5.4 5.2c4.6-.4 9.2-.4 13.8 0 .7 2.1.7 4.4.1 6.6-2.7.3-5.5.4-8.2.2-1.8 1.3-3.6 2.5-5.5 3.4.2-1.1.3-2.2.3-3.3-1-.1-1.7-.4-2.1-.9-.5-2-.5-4 .1-6z"/><path d="M8.2 8.4c2.4-.3 4.8-.3 7.2.1M8.1 11.1c1.6-.2 3.2-.2 4.8.1" stroke-width="1.5"/><circle cx="17.4" cy="18.5" r="1.1" fill="currentColor" stroke="none" opacity=".7"/>',
				network: '<path d="M12 3.7c4.7-.6 8.5 3 8.2 8.1-.2 4.7-3.8 8.5-8.6 8.3-4.6-.2-8-3.9-7.7-8.5.3-4.5 3.7-7.9 8.1-7.9z"/><path d="M4.3 9.6c4.7.5 9.5.4 15.4-.2M4.8 14.4c4.8.3 9.4.2 14.4-.1M12 3.8c-2.3 2.3-3.4 5.2-3.3 8.2.1 3.1 1.2 5.8 3.4 8M12 3.8c2.3 2.4 3.5 5.2 3.4 8.2-.1 3-1.3 5.8-3.3 8" stroke-width="1.45"/><circle cx="15.1" cy="9.3" r="1.1" fill="currentColor" stroke="none"/><circle cx="8.8" cy="14.5" r="1.1" fill="currentColor" stroke="none"/>',
				arrowLeft: '<path d="M19 12 C14.5 11.6 9.5 11.8 5.4 12"/><path d="M11.2 6.2 C9 8.4 7.2 10.2 5.4 12 C7.2 13.8 9 15.6 11.2 17.8"/>',
				arrowRight: '<path d="M5 12 C9.5 11.6 14.5 11.8 18.6 12"/><path d="M12.8 6.2 C15 8.4 16.8 10.2 18.6 12 C16.8 13.8 15 15.6 12.8 17.8"/>',
				arrowDown: '<path d="M12 5 C11.6 9.5 11.8 14.2 12 18.6"/><path d="M6.2 12.8 C8.4 15 10.2 16.8 12 18.6 C13.8 16.8 15.6 15 17.8 12.8"/>',
				moreV: '<path d="M12 3.8 L13.8 5.6 L12 7.4 L10.2 5.6 Z" fill="currentColor" stroke="none"/><path d="M12 10.2 L13.8 12 L12 13.8 L10.2 12 Z" fill="currentColor" stroke="none"/><path d="M12 16.6 L13.8 18.4 L12 20.2 L10.2 18.4 Z" fill="currentColor" stroke="none"/>',
				attach: '<path d="m20.8 11.2-8.8 8.8a5.6 5.6 0 0 1-8-8l8.4-8.4a3.8 3.8 0 1 1 5.4 5.4l-8.2 8.2a1.9 1.9 0 0 1-2.7-2.7l7.8-7.8"/>',
				image: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="9.4" r="1.7" fill="currentColor" stroke="none"/><path d="m4.8 17.2 4.6-4.4 3.4 3.2 2.4-2.3 3.9 3.5"/>',
				doc: '<path d="M14 4H7.2a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 7.2 20h9.6a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.2"/><path d="M8.4 13.2c1.2-.8 2.4.8 3.6 0s2.4.8 3.4 0"/><path d="M8.4 16.5h5"/>',
				planOff: '<rect x="3.6" y="4.2" width="16.8" height="15.6" rx="2.8"/><path d="M3.6 10.4h16.8M10.4 4.2v15.6"/><path d="M14.5 13.5l1.5 1.5 2.4-2.6" stroke-width="1.7"/>',
				planOn: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/><circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none"/>',
				plus: '<path d="M12 5v14M5 12h14"/>',
				x: '<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>',
				sun: '<circle cx="12" cy="12" r="4.1"/><path d="M12 2.2v2.4M12 19.4v2.4M2.2 12h2.4M19.4 12h2.4M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
				moon: '<path d="M19.5 14.8A7.6 7.6 0 1 1 9.2 4.5 6.1 6.1 0 0 0 19.5 14.8z"/><path d="M17.5 4.2v3M16 5.7h3" stroke-width="1.5"/>',
				themeEdit: '<path d="M4.2 19.8 6 14.4 15.6 4.8a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L9.6 18z"/><path d="M13.8 6.6 17.4 10.2"/><path d="M6 14.4 9.6 18"/>',
				themeAdd: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="4 2.2"/><path d="M12 7.8v8.4M7.8 12h8.4"/>',
				themeDelete: '<path d="M4.5 7.2h15"/><path d="M9.4 7.2V5.2a1.4 1.4 0 0 1 1.4-1.4h2.4a1.4 1.4 0 0 1 1.4 1.4v2"/><path d="M6.8 7.2 7.8 18.6a1.8 1.8 0 0 0 1.8 1.6h4.8a1.8 1.8 0 0 0 1.8-1.6l1-11.4"/><path d="M10.4 10.6c.2 2 .2 3.8 0 5.6M13.6 10.6c-.2 2-.2 3.8 0 5.6"/>',
				toolOk: '<path d="M4.8 13.4 C7.2 15.8 8.8 17.2 9.6 18 C12.4 13.8 15.6 9.8 19.4 6.2"/><circle cx="19.2" cy="16.2" r="1.2" fill="currentColor" stroke="none"/>',
				toolError: '<path d="M6.2 6.4 C9.8 10 14.2 14.2 17.8 17.8"/><path d="M17.8 6.4 C14.2 10 9.8 14.2 6.2 17.8"/><circle cx="19.2" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.8" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
				toolRunning: '<svg class="ic ca-run-wheel" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12 C12 7.5 14.8 4.2 18.2 5.4 C16.4 8.6 14.6 10.6 12 12 Z" fill="currentColor" fill-opacity="0.26"/><path d="M12 12 C16.5 12 19.8 14.8 18.6 18.2 C15.4 16.4 13.4 14.6 12 12 Z" fill="currentColor" fill-opacity="0.26"/><path d="M12 12 C12 16.5 9.2 19.8 5.8 18.6 C7.6 15.4 9.4 13.4 12 12 Z" fill="currentColor" fill-opacity="0.26"/><path d="M12 12 C7.5 12 4.2 9.2 5.4 5.8 C8.6 7.6 10.6 9.4 12 12 Z" fill="currentColor" fill-opacity="0.26"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>'
			},

			/* 8 类画室工具调用图标（笔身 .pen-body + 实时墨迹 .ink-line / 指针分层） */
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

			/* 15 类版画与画室风格文件图标 */
			file: {
				image: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.4" cy="9.2" r="1.7" fill="currentColor" stroke="none"/><path d="m4.5 17.5 4.8-4.6 3.4 3.2 2.6-2.4 4.2 3.8"/>',
				code: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.8"/><path d="M9 9.5 6.5 12 9 14.5M15 9.5l2.5 2.5-2.5 2.5M12.8 8.8l-1.6 6.4"/>',
				data: '<path d="M9.2 5C7.2 5 7.4 7.8 7.4 9.3S6.8 12 5 12c1.8 0 2.4 1.2 2.4 2.7S7.2 19 9.2 19"/><path d="M14.8 5c2 0 1.8 2.8 1.8 4.3s.6 2.7 2.4 2.7c-1.8 0-2.4 1.2-2.4 2.7S16.8 19 14.8 19"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
				database: '<ellipse cx="12" cy="6.2" rx="7" ry="2.6"/><path d="M5 6.2v11.6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6.2"/><path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/><circle cx="9.2" cy="15.4" r="0.9" fill="currentColor" stroke="none"/>',
				archive: '<rect x="4" y="4.5" width="16" height="15" rx="3"/><path d="M4 10h16"/><path d="M10.5 7.2h3M12 10v5.5"/><circle cx="12" cy="14.8" r="1.7" fill="currentColor" stroke="none"/>',
				audio: '<circle cx="8.2" cy="17.2" r="2.6"/><path d="M10.8 17.2V6.2l7.2-1.8v9.8"/><circle cx="15.4" cy="14.2" r="2.2"/>',
				video: '<rect x="3" y="5" width="18" height="14" rx="2.8"/><path d="M7 5v14M17 5v14"/><path d="m10.6 9.6 4.2 2.4-4.2 2.4z" fill="currentColor" stroke="none"/>',
				word: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="m8.2 12 1.4 4.5 1.6-3.8 1.6 3.8 1.4-4.5"/>',
				sheet: '<rect x="4" y="4.5" width="16" height="15" rx="2.6"/><path d="M4 9.5h16M4 14.5h16M9.5 4.5v15M14.5 4.5v15"/>',
				slides: '<rect x="3.5" y="4" width="17" height="11.5" rx="2.4"/><path d="M12 15.5v4.5M8 20l4-4.5 4 4.5"/><path d="M7.5 11.8l2.6-2.8 2.4 2 3.2-3.4"/>',
				pdf: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><rect x="7.6" y="12.4" width="8.8" height="4" rx="1" fill="currentColor" stroke="none"/>',
				text: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="M8.2 13c1.3-.7 2.5.7 3.8 0s2.5.7 3.6 0M8.2 16.4h5.6"/>',
				font: '<path d="M5.5 18.8 12 4.8l6.5 14"/><path d="M8.2 14h7.6"/><path d="M4.5 18.8h3.5M16 18.8h3.5"/>',
				exec: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3.2v2.8M12 18v2.8M3.2 12H6M18 12h2.8M5.8 5.8l2 2M16.2 16.2l2 2M18.2 5.8l-2 2M7.8 16.2l-2 2"/>',
				generic: '<path d="M14 4H6.8a2.2 2.2 0 0 0-2.2 2.2v11.6A2.2 2.2 0 0 0 6.8 20h10.4a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M14 4v5h5.4"/><path d="M9.8 11.4a2.2 2.2 0 0 1 4.2.8c0 1.2-2 1.5-2 2.5"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/>'
			}
		},
		/* 16 / 16 全量原创动效（零闪烁、尊重 prefers-reduced-motion） */
		animations: {
			fabIdle: `
				#chat-fab.st-idle svg {
					animation: ca-atelier-drift 4.6s ease-in-out infinite;
				}
				@keyframes ca-atelier-drift {
					0%, 100% { transform: translate(0, 0) rotate(0deg); }
					25% { transform: translate(1.6px, -2.4px) rotate(3deg); }
					50% { transform: translate(0, -3.2px) rotate(0deg); }
					75% { transform: translate(-1.6px, -1.6px) rotate(-3deg); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-idle svg { animation: none; }
				}
			`,
			fabWaiting: `
				#chat-fab.st-waiting svg {
					transform-origin: 50% 20%;
					animation: ca-pendulum-sway 2.4s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
				}
				@keyframes ca-pendulum-sway {
					0%, 100% { transform: rotate(-7deg) translateY(0); }
					50% { transform: rotate(7deg) translateY(-1.5px); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-waiting svg { animation: none; }
				}
			`,
			fabThinking: `
				#chat-fab.st-thinking svg {
					filter: drop-shadow(2px 2px 0 var(--pi-spark)) drop-shadow(-1.5px -1px 0 var(--border));
				}
			`,
			fabGenerating: `
				#chat-fab.st-generating svg {
					animation: ca-brush-glide 1.5s cubic-bezier(0.37, 0, 0.63, 1) infinite;
				}
				@keyframes ca-brush-glide {
					0%, 100% { transform: translate(-2.2px, 0.8px) rotate(-6deg) scale(1.03, 0.97); }
					50% { transform: translate(2.2px, -1.6px) rotate(6deg) scale(0.97, 1.03); }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.st-generating svg { animation: none; }
				}
			`,
			fabTool: `
				#chat-fab.st-tool svg {
					filter: drop-shadow(2px 2px 0 var(--green)) drop-shadow(-1.5px 1px 0 var(--border));
					animation: ca-tool-hop 1.15s ease-in-out infinite;
				}
				@keyframes ca-tool-hop {
					0%, 100% { transform: translateY(0) rotate(-4deg); }
					45% { transform: translateY(-2.8px) rotate(5deg); }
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
				details.thinking:not([open]):not(.streaming) summary .tri .cocoon {
					opacity: 1;
					transform: scale(1);
				}
				details.thinking:not([open]):not(.streaming) summary .tri .butterfly {
					opacity: 0;
					transform: scale(0.35);
				}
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
					fill-opacity: 0.38;
				}
				details.thinking[open] summary .tri .wing-r {
					transform: scaleX(1.06) rotate(8deg);
					fill-opacity: 0.38;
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
					animation: ca-compass-seek 1.4s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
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
					overflow: visible;
				}
				#chat-fab.pi-tap svg .ca-nib {
					transform-origin: 24px 24px;
					animation: ca-nib-flick 0.46s cubic-bezier(0.22, 1, 0.36, 1) 1;
				}
				#chat-fab.pi-tap svg .ca-arc {
					transform-origin: 24px 24px;
					animation: ca-arc-whip 0.46s cubic-bezier(0.22, 1, 0.36, 1) 1;
				}
				#chat-fab.pi-tap svg .ca-drop-1 {
					transform-origin: 38.2px 9.6px;
					animation: ca-splatter-1 0.46s cubic-bezier(0.16, 1, 0.3, 1) 1;
				}
				#chat-fab.pi-tap svg .ca-drop-2 {
					transform-origin: 10.2px 14.2px;
					animation: ca-splatter-2 0.46s cubic-bezier(0.16, 1, 0.3, 1) 1;
				}
				#chat-fab.pi-tap svg .ca-drop-3 {
					transform-origin: 21.4px 40.8px;
					animation: ca-splatter-3 0.46s cubic-bezier(0.16, 1, 0.3, 1) 1;
				}
				#chat-fab.pi-tap svg .ca-spark-star {
					transform-origin: 35.5px 39.2px;
					animation: ca-star-burst 0.46s cubic-bezier(0.22, 1, 0.36, 1) 1;
				}
				@keyframes ca-nib-flick {
					0%   { transform: translate(0, 0) rotate(0deg) scale(1); }
					22%  { transform: translate(-4px, 4.2px) rotate(-20deg) scale(0.90); }
					58%  { transform: translate(2.6px, -3px) rotate(14deg) scale(1.12); }
					100% { transform: translate(0, 0) rotate(0deg) scale(1); }
				}
				@keyframes ca-arc-whip {
					0%   { stroke-dashoffset: 96; transform: scale(0.84) rotate(-28deg); opacity: 0.45; }
					55%  { stroke-dashoffset: 0; transform: scale(1.08) rotate(8deg); opacity: 1; }
					100% { stroke-dashoffset: 0; transform: scale(1) rotate(0deg); opacity: 0.88; }
				}
				@keyframes ca-splatter-1 {
					0%   { transform: translate(-8px, 6px) scale(0.25); opacity: 0.2; }
					48%  { transform: translate(4.8px, -4.5px) scale(1.48); opacity: 1; }
					100% { transform: translate(0, 0) scale(1); opacity: 0.9; }
				}
				@keyframes ca-splatter-2 {
					0%   { transform: translate(7px, 5px) scale(0.25); opacity: 0.2; }
					52%  { transform: translate(-4.5px, -3.6px) scale(1.42); opacity: 1; }
					100% { transform: translate(0, 0) scale(1); opacity: 0.62; }
				}
				@keyframes ca-splatter-3 {
					0%   { transform: translate(3px, -7px) scale(0.25); opacity: 0.2; }
					56%  { transform: translate(-2.6px, 4.4px) scale(1.45); opacity: 1; }
					100% { transform: translate(0, 0) scale(1); opacity: 0.56; }
				}
				@keyframes ca-star-burst {
					0%   { transform: scale(0.35) rotate(0deg); opacity: 0.3; }
					52%  { transform: scale(1.52) rotate(90deg); opacity: 1; }
					100% { transform: scale(1) rotate(90deg); opacity: 0.78; }
				}
				@media (prefers-reduced-motion: reduce) {
					#chat-fab.pi-tap svg .ca-nib,
					#chat-fab.pi-tap svg .ca-arc,
					#chat-fab.pi-tap svg .ca-drop-1,
					#chat-fab.pi-tap svg .ca-drop-2,
					#chat-fab.pi-tap svg .ca-drop-3,
					#chat-fab.pi-tap svg .ca-spark-star { animation: none; }
				}
			`
		},
		piMotion: {
			/* 灵动舒展的画笔泼墨弹性阻尼 */
			damp: 9,
			states: {
				/* 笔尖蓄墨旋舞：黄金双频轻盈舒展 + 弧环呼吸 */
				thinking: (t) => {
					const w1 = Math.sin(t * 2.8);
					const w2 = Math.cos(t * 4.4);
					return {
						sx: 1 + w1 * 0.12 + w2 * 0.04,
						sy: 1 - w1 * 0.09 + Math.sin(t * 5.2) * 0.04,
						rot: Math.sin(t * 2.2) * 0.19,
						lw: 3.4 + (0.5 + 0.5 * w1) * 1.2,
						spark: 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(t * 3.8))
					};
				},
				/* 挥毫泼墨：落笔压锋 → 滑行起势 → 提笔飞白 */
				tool: (t) => {
					const beat = Math.sin(t * 5.6);
					const lift = Math.cos(t * 2.8);
					return {
						sx: 1 + beat * 0.10,
						sy: 1 - beat * 0.09,
						rot: beat * 0.25 + lift * 0.06,
						lw: 3.2 + (0.5 + 0.5 * lift) * 1.4,
						spark: 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 5.6), 2)
					};
				},
				/* 墨韵涟漪：舒缓摆动与线宽律动 */
				loading: (t) => {
					const r = Math.sin(t * 3.4);
					return {
						sx: 1 + r * 0.08,
						sy: 1 - r * 0.07,
						rot: Math.cos(t * 2.4) * 0.15,
						lw: 3.5 + Math.sin(t * 4.2) * 1.0,
						spark: 0.4 + 0.35 * Math.sin(t * 4.2)
					};
				}
			},
			/* 点击触发「落笔甩墨」：连点时左右交替挥锋，配合分层 SVG 飞溅动画 */
			onClick: (cur) => ({
				sx: 1.12,
				sy: 0.90,
				rot: cur && cur.rot < -0.04 ? 0.28 : -0.32,
				lw: 4.9,
				spark: 1.0
			})
		},
		css: `
			/* 漫彩画室 · 中性版画手绘版：孔版网点画纸 + 单色柿红墨线装帧 + 双层硬边墨影（零彩虹条） */
			[data-theme-plugin="${ID}"] body {
				letter-spacing: 0.012em;
			}
			[data-theme-plugin="${ID}"] #screen-chat::before {
				content: "";
				position: fixed;
				inset: 0;
				pointer-events: none;
				z-index: 0;
				background-image:
					radial-gradient(circle at 12% 10%, var(--accent-soft) 0%, transparent 36%),
					radial-gradient(var(--border) 0.85px, transparent 0.85px);
				background-size: 100% 100%, 20px 20px;
				opacity: 0.34;
			}
			[data-theme-plugin="${ID}"][data-theme="light"] #screen-chat::before {
				opacity: 0.44;
			}
			/* 顶栏：画册双线墨边装帧（干净利落，无彩虹条） */
			[data-theme-plugin="${ID}"] .topbar.chat-top {
				background: var(--surface-2);
				border-bottom: 2px solid var(--border);
				box-shadow: 0 2px 0 var(--surface-1);
				position: relative;
			}
			[data-theme-plugin="${ID}"] .chat-title {
				font-weight: 800;
				letter-spacing: 0.025em;
			}
			/* 上下文进度条：克制单色墨水笔触条 */
			[data-theme-plugin="${ID}"] .ctx-bar {
				height: 6.5px;
				border-radius: 999px;
				border: 1.5px solid var(--border);
				background: var(--surface-0);
				overflow: hidden;
			}
			[data-theme-plugin="${ID}"] .ctx-fill {
				border-radius: inherit;
				background: var(--accent);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.warn .ctx-fill {
				background: var(--yellow);
			}
			[data-theme-plugin="${ID}"] .ctx-chip.danger .ctx-fill {
				background: var(--red);
			}
			[data-theme-plugin="${ID}"] .ctx-label {
				font-weight: 700;
				color: var(--accent);
			}
			/* 用户消息：清爽鼠尾草/岩青版画对白框 + 双层硬边墨影 */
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
			/* 代码块：漫画画框装帧 + 浅彩顶栏 */
			[data-theme-plugin="${ID}"] .codeblock {
				border: 1.5px solid var(--border);
				box-shadow: 3px 3px 0 var(--accent-soft), 4px 4px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .codeblock-head {
				background: var(--surface-2);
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
			[data-theme-plugin="${ID}"] .q-head {
				border: 1.5px dashed var(--border);
				background: var(--surface-2);
			}
			[data-theme-plugin="${ID}"] .queue-banner,
			[data-theme-plugin="${ID}"] .shell-bar {
				background: var(--surface-2);
				border-bottom: 1.5px dashed var(--border);
			}
			/* 思考块 & 工具卡：铅笔虚线边栏 */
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
			/* 长工具输出展开按钮（无底色无边框，贴合版画质感） */
			[data-theme-plugin="${ID}"] .expand-btn {
				font-weight: 700;
				letter-spacing: 0.02em;
			}
			/* 底部输入区：画室调色台底栏（严格去气泡化） */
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
			/* 弹层与菜单抽屉：版画卡片双层墨影 */
			[data-theme-plugin="${ID}"] .ct-pop,
			[data-theme-plugin="${ID}"] .pending-dialog,
			[data-theme-plugin="${ID}"] .menu-panel {
				border: 1.5px solid var(--border);
				box-shadow: 4px 4px 0 var(--accent-soft), 5px 5px 0 var(--border);
			}
			[data-theme-plugin="${ID}"] .menu-handle {
				width: 44px;
				height: 4px;
				background: var(--border);
			}
			/* 思考强度滑块：多彩滑槽与圆润颜料滴滑块 */
			[data-theme-plugin="${ID}"] .tsl-track {
				background: var(--surface-0);
				border: 1.5px solid var(--border);
			}
			[data-theme-plugin="${ID}"] .tsl-thumb {
				background: var(--accent);
				border: 2px solid var(--surface-2);
				box-shadow: 0 2px 0 var(--border);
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
