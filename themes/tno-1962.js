// 内置主题外置文件: tno-1962 (TNO · 新秩序 1962)。原为 web/app.js 的 BUILTIN_THEME_PLUGINS 成员,
// 现按「一主题一文件」外置; app.js 启动时经 PI_THEME_PLUGINS_QUEUE 统一注册(含划走隐藏/会话内找回)。
(() => {
	const plugin = 	{
			id: "tno-1962",
			widgets: { thinkSelector: "chip" },
			name: "TNO · 新秩序 1962",
			swatch: "#34f5e6",
			tokens: {
				common: {
				// 滚动条：方角细杆，与机箱倒角一致（悬停转电光青）
				"--scrollbar-size": "10px",
				"--scrollbar-gap": "2px",
				"--scrollbar-radius": "0px",
				"--scrollbar-thumb-hover": "var(--accent)",
				"--scrollbar-track": "transparent",

					"--radius-sm": "0px",
					"--radius": "0px",
					"--radius-md": "0px",
					"--radius-lg": "0px",
					"--radius-pill": "0px"
				},
				dark: {
				// 滚动条滑块：主色的低透明度版，悬停再转实心主色
				"--scrollbar-thumb": "rgba(52, 245, 230, 0.34)",
					/* TNO 经典 EGA/CRT 荧光青 + 深冷青墨黑 */
					"--accent": "#34f5e6",
					"--accent-strong": "#12b8aa",
					"--pi-spark": "#8afff5",
					"--accent-bg": "#0b2a2d",
					"--accent-ink": "#041315",
					"--accent-soft": "rgba(52, 245, 230, 0.18)",
					/* 4 档 CRT 深冷青黑表面层级 */
					"--surface-0": "#071012",
					"--surface-1": "#0c1a1e",
					"--surface-2": "#102328",
					"--surface-3": "#173238",
					"--user-bg": "#0d1f24",
					"--code-bg": "#050c0e",
					"--border": "#1d5459",
					"--border-hover": "#34f5e6",
					"--text": "#d8f6f4",
					"--muted": "#6ca4a4",
					/* TNO 标志性 EGA 告警与读数语义色 */
					"--green": "#4be38a",
					"--red": "#ef4758",
					"--yellow": "#f2be4c",
					"--green-bg": "#0b2419",
					"--red-bg": "#2b0f14",
					"--yellow-bg": "#261d0b",
					"--red-ink": "#ff9ea8"
				},
				light: {
				"--scrollbar-thumb": "rgba(11, 110, 106, 0.34)",
					/* 日间模式：TNO 事件窗口「冷战机密档案纸（Classified Dossier）」风格 */
					"--accent": "#0b6e6a",
					"--accent-strong": "#074f4c",
					"--pi-spark": "#14b8a6",
					"--accent-bg": "#dcebe8",
					"--accent-ink": "#f7f4eb",
					"--accent-soft": "rgba(11, 110, 106, 0.14)",
					"--surface-0": "#ebe5d5",
					"--surface-1": "#e1dac7",
					"--surface-2": "#f2ede0",
					"--surface-3": "#d5ccb6",
					"--user-bg": "#dfd7c3",
					"--code-bg": "#e4ddcb",
					"--border": "#9a917c",
					"--border-hover": "#0b6e6a",
					"--text": "#191815",
					"--muted": "#5b574c",
					"--green": "#1b7a43",
					"--red": "#b4232c",
					"--yellow": "#9c6b08",
					"--green-bg": "#dcece1",
					"--red-bg": "#f3dddd",
					"--yellow-bg": "#efe5c9",
					"--red-ink": "#9e1c24"
				}
			},
			icons: {
				/* TNO 冷战战略终端徽标：四角战术瞄准框 + 锋利切角军工 Π（无任何圆头） */
				pi: '<polyline points="4,13 4,4 13,4" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" opacity="0.55"/><polyline points="35,4 44,4 44,13" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" opacity="0.55"/><polyline points="44,35 44,44 35,44" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" opacity="0.55"/><polyline points="13,44 4,44 4,35" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" opacity="0.55"/><polygon points="10,12 38,12 38,16.5 32.5,16.5 32.5,35.5 35.5,35.5 35.5,38 26.5,38 26.5,35.5 28.5,35.5 28.5,16.5 19.5,16.5 19.5,35.5 21.5,35.5 21.5,38 12.5,38 12.5,35.5 15.5,35.5 15.5,16.5 10,16.5" fill="currentColor" stroke="none"/><rect x="22.8" y="21" width="2.4" height="2.4" fill="currentColor" opacity="0.45"/>',
				/* TNO 雷达准星菱形思考图标（20x20，与“思考中…”文字完全独立） */
				thinking: '<polygon points="10,1.5 18.5,10 10,18.5 1.5,10" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="8.2" y="8.2" width="3.6" height="3.6" fill="currentColor" stroke="none"/>',
				/* 硬核直角战术输入区图标（24x24） */
				bang: {
					m0: '<polyline points="4,7 10,12 4,17"/><line x1="12" y1="17" x2="20" y2="17"/>',
					m1: '<rect x="10.8" y="4" width="2.4" height="11" fill="currentColor" stroke="none"/><rect x="10.8" y="17.5" width="2.4" height="2.4" fill="currentColor" stroke="none"/>',
					m2: '<rect x="7.5" y="4.5" width="2.2" height="10.5" fill="currentColor" stroke="none"/><rect x="7.5" y="17.5" width="2.2" height="2.2" fill="currentColor" stroke="none"/><rect x="14.3" y="4.5" width="2.2" height="10.5" fill="currentColor" stroke="none"/><rect x="14.3" y="17.5" width="2.2" height="2.2" fill="currentColor" stroke="none"/>'
				},
				refresh: '<polyline points="20,4 20,10 14,10"/><polyline points="4,20 4,14 10,14"/><polyline points="4,10 4,5 19.5,5"/><polyline points="20,14 20,19 4.5,19"/>',
				compact: '<polyline class="c-tl" points="9,4 9,9 4,9"/><polyline class="c-tr" points="15,4 15,9 20,9"/><polyline class="c-br" points="20,15 15,15 15,20"/><polyline class="c-bl" points="4,15 9,15 9,20"/>',
				steer: '<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="none" stroke="currentColor" stroke-width="1.8"/>',
				queue: '<line x1="3" y1="6" x2="14" y2="6"/><line x1="3" y1="12" x2="14" y2="12"/><line x1="3" y1="18" x2="11" y2="18"/><line x1="17" y1="13" x2="17" y2="21"/><line x1="13" y1="17" x2="21" y2="17"/>',
				send: '<polygon points="4,5 20,12 4,19 7.5,12" fill="none" stroke="currentColor" stroke-width="1.9"/>',
				stop: '<rect x="5.5" y="5.5" width="13" height="13" fill="currentColor" stroke="none"/>',
				terminal: '<rect x="3" y="4" width="18" height="16"/><polyline points="7,9 11,12 7,15"/><line x1="13" y1="15" x2="17" y2="15"/>',
				perm: '<polygon points="12,2.5 20,6 20,13 12,21 4,13 4,6"/>',
				permModes: {
					strict: '<polygon points="12,2.5 20,6 20,13 12,21 4,13 4,6"/><rect x="9" y="10.5" width="6" height="4.5"/><polyline points="10.3,10.5 10.3,8.5 13.7,8.5 13.7,10.5"/>',
					ask: '<polygon points="12,2.5 20,6 20,13 12,21 4,13 4,6"/><polyline points="10,9.5 10,8 14,8 14,11 12,11 12,12.8"/><rect x="11.1" y="14.5" width="1.8" height="1.8" fill="currentColor" stroke="none"/>',
					allow: '<polygon points="12,2.5 20,6 20,13 12,21 4,13 4,6" opacity="0.45"/><polygon points="13.2,7 8.8,12.8 11.8,12.8 10.8,17.2 15.2,11.4 12.2,11.4" fill="currentColor" stroke="none"/>'
				},
				model: '<rect x="6" y="6" width="12" height="12"/><rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
				/* TNO 直角能源格思考强度指示器（0px 直角分段能量条） */
				effort: [
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/>',
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/>',
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/>',
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/>',
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="0.16"/>',
					'<rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/>',
					'<rect x="0.8" y="4.5" width="20.4" height="15" stroke-width="1" opacity="0.55"/><rect x="2" y="6" width="18" height="12" stroke-width="1.6"/><rect x="20.5" y="9.5" width="2" height="5" fill="currentColor" stroke="none"/><rect x="4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="6.8" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="9.6" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="12.4" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/><rect x="15.2" y="8" width="2" height="8" fill="currentColor" stroke="none" opacity="1"/>'
				],
				ui: {
					// 侧栏应用图标：tno-1962 风格的九个入口
					lab: '<rect x="9" y="3.5" width="6" height="3.4" fill="none" stroke="currentColor" stroke-width="1.6"/><polygon points="9,6.9 15,6.9 20.5,18.6 18.8,20.5 5.2,20.5 3.5,18.6" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="7.4" y1="14.5" x2="16.6" y2="14.5" stroke="currentColor" stroke-width="1.6"/><rect x="9.2" y="16.6" width="2" height="2" fill="currentColor" stroke="none"/><rect x="13" y="16.6" width="2" height="2" fill="currentColor" stroke="none"/>',
					cockpit: '<polyline points="6,17 4,12 6,7 12,4 18,7 20,12 18,17" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="16.5" x2="16" y2="9" stroke="currentColor" stroke-width="1.6"/><rect x="10.8" y="15.3" width="2.4" height="2.4" fill="currentColor" stroke="none"/><line x1="4.5" y1="20" x2="19.5" y2="20" stroke="currentColor" stroke-width="1.4"/>',
					container: '<polygon points="12,3.5 20,8 20,16 12,20.5 4,16 4,8" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="4,8 12,12.5 20,8" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="12.5" x2="12" y2="20.5" stroke="currentColor" stroke-width="1.6"/><rect x="14" y="14" width="3" height="3" fill="currentColor" stroke="none" opacity="0.55"/>',
					usage: '<line x1="4" y1="20" x2="20" y2="20" stroke="currentColor" stroke-width="1.6"/><rect x="5" y="14" width="3" height="6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="10.5" y="9.5" width="3" height="10.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="16" y="5" width="3" height="15" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="16.8" y="5.8" width="1.4" height="1.4" fill="currentColor" stroke="none"/>',
					sources: '<rect x="5" y="4.2" width="14" height="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="9" width="18" height="4" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="4.5" y="14.5" width="15" height="5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="7.5" y1="17" x2="16.5" y2="17" stroke="currentColor" stroke-width="1.4"/>',
					skills: '<rect x="4" y="4" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="14" y="4" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="14" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="14.5" y="14.5" width="5" height="5" fill="currentColor" stroke="none"/><line x1="10" y1="7" x2="14" y2="7" stroke="currentColor" stroke-width="1.5"/><line x1="7" y1="10" x2="7" y2="14" stroke="currentColor" stroke-width="1.5"/>',
					requests: '<rect x="3" y="5" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.6"/><polyline points="5.5,12.5 8,12.5 9.5,8 12,16 14,10.5 15.5,12.5 18.5,12.5" fill="none" stroke="currentColor" stroke-width="1.6"/>',
					feedback: '<polygon points="3.5,4.5 20.5,4.5 20.5,16 12,16 7,20 7,16 3.5,16" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="7" y1="8.5" x2="17" y2="8.5" stroke="currentColor" stroke-width="1.6"/><line x1="7" y1="12" x2="14" y2="12" stroke="currentColor" stroke-width="1.6"/>',
					network: '<rect x="4" y="4" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="12" y1="4" x2="12" y2="20" stroke="currentColor" stroke-width="1.6"/><line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="1.6"/><polygon points="12,9 15,12 12,15 9,12" fill="currentColor" stroke="none"/>',
					arrowLeft: '<polyline points="12,5 5,12 12,19"/><line x1="6" y1="12" x2="20" y2="12"/>',
					arrowRight: '<polyline points="12,5 19,12 12,19"/><line x1="18" y1="12" x2="4" y2="12"/>',
					arrowDown: '<polyline points="5,12 12,19 19,12"/><line x1="12" y1="4" x2="12" y2="18"/>',
					moreV: '<rect x="10.4" y="4" width="3.2" height="3.2" fill="currentColor" stroke="none"/><rect x="10.4" y="10.4" width="3.2" height="3.2" fill="currentColor" stroke="none"/><rect x="10.4" y="16.8" width="3.2" height="3.2" fill="currentColor" stroke="none"/>',
					attach: '<polyline points="18,10 10,18 6,14 15,5 20,10 11,19"/>',
					planOff: '<rect x="3.5" y="4.5" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="6" x2="20" y2="6"/><rect x="3.5" y="10.5" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="12" x2="20" y2="12"/><rect x="3.5" y="16.5" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="18" x2="20" y2="18"/>',
					planOn: '<rect x="5" y="10" width="14" height="10"/><polyline points="8,10 8,6 16,6 16,10"/><rect x="10.8" y="13.5" width="2.4" height="3" fill="currentColor" stroke="none"/>',
					plus: '<line x1="12" y1="4" x2="12" y2="20"/><line x1="4" y1="12" x2="20" y2="12"/>',
					x: '<line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/>'
				},
				tool: {
					bash: '<rect x="3" y="4" width="18" height="16"/><polyline points="7,9 11,12 7,15"/><line x1="13" y1="15" x2="17" y2="15"/>',
					read: '<rect x="4" y="3.5" width="16" height="17"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="13" y2="16"/>',
					write: '<polygon points="4,4 15,4 20,9 20,20 4,20"/><polyline points="15,4 15,9 20,9"/><line x1="12" y1="12" x2="12" y2="17"/><line x1="9.5" y1="14.5" x2="14.5" y2="14.5"/>',
					edit: '<polygon points="15,3 21,9 9,21 3,21 3,15"/>',
					grep: '<polygon points="10,3 17,10 10,17 3,10"/><line x1="15" y1="15" x2="21" y2="21"/>',
					find: '<rect x="4" y="4" width="16" height="16"/><line x1="12" y1="2" x2="12" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
					ls: '<rect x="3.5" y="5" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="6.5" x2="20" y2="6.5"/><rect x="3.5" y="10.5" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="12" x2="20" y2="12"/><rect x="3.5" y="16" width="3" height="3" fill="currentColor" stroke="none"/><line x1="9" y1="17.5" x2="20" y2="17.5"/>',
					default: '<polygon points="12,3 21,8 21,16 12,21 3,16 3,8"/><rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none"/>'
				}
			},
			animations: {
				thinkingIcon: `
					details.thinking.streaming summary .tri {
						color: var(--accent);
						filter: drop-shadow(0 0 6px var(--accent-soft));
						animation: tno-reticle-spin 2s steps(8) infinite;
					}
					@keyframes tno-reticle-spin { to { transform: rotate(360deg); } }
				`,
				thinkingLabel: `
					details.thinking.streaming summary .tlabel {
						color: var(--accent);
						letter-spacing: 0.08em;
						text-shadow: 0 0 8px var(--accent-soft);
						animation: tno-crt-flicker 1.2s steps(2) infinite;
					}
					@keyframes tno-crt-flicker { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }
				`,
				toolIconRunning: `
					details.tool-exec.running summary .ic {
						filter: drop-shadow(0 0 5px var(--accent-soft));
						animation: tno-tool-pulse 0.8s steps(2) infinite;
					}
					@keyframes tno-tool-pulse { 50% { opacity: 0.35; } }
				`,
				toolIconDone: `
					details.tool-exec.ok summary .ic { color: var(--accent); }
					details.tool-exec.error summary .ic { color: var(--red); filter: drop-shadow(0 0 5px var(--red-bg)); }
				`,
				effortTransition: `
					.effort > svg {
						transition: opacity 0.14s linear, transform 0.16s steps(4);
						transform: translateY(4px) scale(0.92);
					}
					.effort > svg.on {
						transform: translateY(0) scale(1);
						filter: drop-shadow(0 0 5px var(--accent-soft));
					}
				`,
				permTransition: `
					.perm-ic > svg {
						transition: opacity 0.14s linear, transform 0.16s steps(4);
						transform: translateY(4px) scale(0.88);
					}
					.perm-ic > svg.on {
						transform: translateY(0) scale(1);
						filter: drop-shadow(0 0 5px var(--accent-soft));
					}
				`,
				fabIdle: `
					#chat-fab svg {
						filter: drop-shadow(0 0 7px var(--accent-soft));
					}
				`,
				sendReady: `
					#btn-send.ready svg {
						filter: drop-shadow(0 0 6px var(--accent-soft));
					}
				`,
				fabClick: `
					#chat-fab.pi-tap svg {
						animation: tno-pi-lockon 0.42s steps(4) 1;
					}
					@keyframes tno-pi-lockon {
						0%   { filter: drop-shadow(0 0 14px var(--accent)); opacity: 1; }
						25%  { filter: drop-shadow(0 0 2px var(--accent)); opacity: 0.45; }
						50%  { filter: drop-shadow(0 0 18px var(--pi-spark)); opacity: 1; }
						100% { filter: drop-shadow(0 0 7px var(--accent-soft)); opacity: 1; }
					}
				`
			},
			piMotion: {
				damp: 26,
				states: {
					thinking: (t) => ({ sx: 1 + Math.sign(Math.sin(t * 4.5)) * 0.09, sy: 1 - Math.sign(Math.sin(t * 4.5)) * 0.09, rot: 0, lw: 4.8, spark: 0.55 + 0.35 * Math.sin(t * 8) }),
					tool: (t) => ({ sx: 1, sy: 1, rot: Math.round(Math.sin(t * 6.5) * 2) * 0.06, lw: 4.8, spark: (Math.floor(t * 6) % 2) ? 0.95 : 0.25 }),
					loading: (t) => ({ sx: 1, sy: 1, rot: 0, lw: 4.0 + (Math.floor(t * 5) % 2) * 2.0, spark: 0.5 }),
					onClick: () => ({ sx: 1.18, sy: 0.84, rot: 0.14, lw: 5.4, spark: 1.0 })
				}
			},
			/* TNO 完整视觉外壳：CRT 极细扫描线 + 顶栏深青渐变高亮底线 + 分段式上下文刻度条 + 四角战术角标 */
			css: `
				[data-theme-plugin="tno-1962"] body {
					font-variant-numeric: tabular-nums;
					letter-spacing: 0.015em;
				}
				/* CRT 极克制扫描线与暗角（仅暗色模式启用，完全不遮挡交互） */
				[data-theme-plugin="tno-1962"]:not([data-theme="light"]) #screen-chat::after {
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
							rgba(0, 0, 0, 0.14) 2px,
							rgba(0, 0, 0, 0.14) 3px
						),
						radial-gradient(circle at 50% 45%, transparent 62%, rgba(0, 0, 0, 0.32) 100%);
				}
				/* 顶栏：TNO 战略面板标题栏（深青渐变 + 荧光青底边线 + 微光文字） */
				[data-theme-plugin="tno-1962"] .topbar.chat-top {
					background: linear-gradient(180deg, var(--surface-2) 0%, var(--surface-0) 100%);
					border-bottom: 1px solid var(--accent);
					box-shadow: 0 1px 12px var(--accent-soft);
				}
				[data-theme-plugin="tno-1962"] .chat-title {
					font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, "PingFang SC", monospace;
					letter-spacing: 0.05em;
					text-transform: uppercase;
					text-shadow: 0 0 8px var(--accent-soft);
				}
				/* 上下文占用条：TNO 标志性分段刻度进度条 */
				[data-theme-plugin="tno-1962"] .ctx-bar {
					height: 6px;
					border-radius: 999px;
					border: 1px solid var(--border);
					background: var(--surface-0);
					padding: 1px;
				}
				[data-theme-plugin="tno-1962"] .ctx-fill {
					border-radius: inherit;
					background: repeating-linear-gradient(
						90deg,
						var(--accent) 0px,
						var(--accent) 6px,
						var(--surface-0) 6px,
						var(--surface-0) 8px
					);
					box-shadow: 0 0 8px var(--accent-soft);
				}
				[data-theme-plugin="tno-1962"] .ctx-chip.warn .ctx-fill {
					background: repeating-linear-gradient(90deg, var(--yellow) 0px, var(--yellow) 6px, var(--surface-0) 6px, var(--surface-0) 8px);
				}
				[data-theme-plugin="tno-1962"] .ctx-chip.danger .ctx-fill {
					background: repeating-linear-gradient(90deg, var(--red) 0px, var(--red) 6px, var(--surface-0) 6px, var(--surface-0) 8px);
				}
				[data-theme-plugin="tno-1962"] .ctx-label {
					color: var(--accent);
					font-weight: 700;
					letter-spacing: 0.04em;
				}
				/* 用户消息：TNO 情报指令条，纯色底保留战术边框。 */
				[data-theme-plugin="tno-1962"] .msg-user {
					background: var(--user-bg);
					border-left: 2px solid var(--accent);
					border-top: 1px solid var(--border);
					border-right: 1px solid var(--border);
					border-bottom: 1px solid var(--border);
					box-shadow: none;
				}
				/* 助手引用块与代码块：CRT 仪器读数盒 + 顶部双线压边 */
				[data-theme-plugin="tno-1962"] .md blockquote {
					border-left: 2px solid var(--yellow);
					border-top: 1px solid var(--border);
					border-right: 1px solid var(--border);
					border-bottom: 1px solid var(--border);
					background: var(--surface-1);
				}
				[data-theme-plugin="tno-1962"] .md code {
					border-color: var(--border);
					color: var(--accent);
					background: var(--surface-1);
				}
				[data-theme-plugin="tno-1962"] .codeblock {
					border: 1px solid var(--border);
					box-shadow: inset 0 0 16px rgba(0, 0, 0, 0.35), 0 0 10px var(--accent-soft);
				}
				/* 亮色档案纸：黑内阴影会把代码块压暗，换成极淡的青墨内阴影。 */
				[data-theme-plugin="tno-1962"][data-theme="light"] .codeblock {
					box-shadow: inset 0 0 10px rgba(11, 110, 106, 0.08);
				}
				[data-theme-plugin="tno-1962"] .codeblock-head {
					background: linear-gradient(90deg, var(--surface-2), var(--surface-1));
					border-bottom: 1px solid var(--border);
					color: var(--accent);
					font-family: ui-monospace, Menlo, monospace;
					letter-spacing: 0.06em;
					text-transform: uppercase;
				}
				/* 思考块 & 工具行：等宽终端情报日志风 */
				[data-theme-plugin="tno-1962"] details.thinking summary .tlabel,
				[data-theme-plugin="tno-1962"] .tool-label {
					letter-spacing: 0.06em;
					color: var(--accent);
				}
				[data-theme-plugin="tno-1962"] details.thinking .thinking-body,
				[data-theme-plugin="tno-1962"] .tool-body {
					border-left: 1px solid var(--accent);
				}
				/* 底部输入区：冷战控制台底栏（顶亮青分割线 + 锐角终端输入框） */
				[data-theme-plugin="tno-1962"] .composer {
					background: linear-gradient(180deg, var(--surface-1) 0%, var(--surface-0) 100%);
					border-top: 1px solid var(--accent);
					box-shadow: 0 -2px 14px var(--accent-soft);
				}
				[data-theme-plugin="tno-1962"] .composer-main textarea {
					border: 1px solid var(--border);
					background: var(--surface-0);
					box-shadow: inset 0 0 12px var(--accent-soft);
				}
				/* 内阴影只给暗夜：纸色底上叠两层 45% 黑会把输入框压成深灰块。 */
				[data-theme-plugin="tno-1962"]:not([data-theme="light"]) .composer-main textarea {
					box-shadow: inset 0 0 12px rgba(0, 0, 0, 0.45);
				}
				[data-theme-plugin="tno-1962"] .composer-main textarea:focus {
					border-color: var(--accent);
					box-shadow: inset 0 0 12px var(--accent-soft), 0 0 8px var(--accent-soft);
				}
				/* 弹层与底部抽屉：TNO 机密面板双层框线 */
				[data-theme-plugin="tno-1962"] .ct-pop,
				[data-theme-plugin="tno-1962"] .pending-dialog,
				[data-theme-plugin="tno-1962"] .menu-panel {
					border: 1px solid var(--accent);
					box-shadow: var(--shadow-lg), inset 0 0 18px var(--accent-soft);
				}
				[data-theme-plugin="tno-1962"] .menu-handle {
					width: 48px;
					height: 2px;
					background: var(--accent);
				}
				[data-theme-plugin="tno-1962"] .tsl-track {
					border: 1px solid var(--border);
					background: var(--surface-0);
				}
				[data-theme-plugin="tno-1962"] .tsl-thumb {
					border-radius: 0;
					width: 12px;
					height: 18px;
					background: var(--accent);
					border: 1px solid var(--text);
				}
			`
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
