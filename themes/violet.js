// 内置主题外置文件: violet。原为 web/app.js 的 BUILTIN_THEME_PLUGINS 成员,
// 现按「一主题一文件」外置; app.js 启动时经 PI_THEME_PLUGINS_QUEUE 统一注册(含划走隐藏/会话内找回)。
(() => {
	const plugin = {
			id: "violet",
			widgets: { thinkSelector: "hex" },
			name: "暮紫",
			swatch: "#a78bfa",
			tokens: {
				dark: {
					"--accent": "#a78bfa",
					"--accent-strong": "#8b5cf6",
					"--pi-spark": "#e879f9",
					"--accent-bg": "#21183b",
					"--accent-ink": "#ffffff",
					"--accent-soft": "rgba(167, 139, 250, 0.16)"
				},
				light: {
					"--accent": "#6d28d9",
					"--accent-strong": "#7c3aed",
					"--pi-spark": "#a855f7",
					"--accent-bg": "#f1ebfe",
					"--accent-ink": "#ffffff",
					"--accent-soft": "rgba(109, 40, 217, 0.11)"
				}
			},
			icons: {
				ui: {
					// 侧栏应用图标：violet 风格的九个入口
					lab: '<path d="M9.5 4h5M10.6 4v4.6c-2 1.8-5.1 4.4-5.1 7.6A3.9 3.9 0 0 0 9.4 20h5.2a3.9 3.9 0 0 0 3.9-3.8c0-3.2-3.1-5.8-5.1-7.6V4"/><path d="M9.2 16.1c1.7 1.4 3.9 1.4 5.6 0" opacity=".6"/><path d="M12.4 12.4c.3 1.5.8 2 2.3 2.3-1.5.3-2 .8-2.3 2.3-.3-1.5-.8-2-2.3-2.3 1.5-.3 2-.8 2.3-2.3z" fill="currentColor" stroke="none"/>',
					cockpit: '<path d="M4 17.2a8.2 8.2 0 0 1 15.8-2.4"/><path d="M12 16.5 16.1 9.7"/><circle cx="12" cy="16.6" r="1.5" fill="currentColor" stroke="none"/><path d="M17.9 6.4c.4 1.8.9 2.3 2.7 2.7-1.8.4-2.3.9-2.7 2.7-.4-1.8-.9-2.3-2.7-2.7 1.8-.4 2.3-.9 2.7-2.7z" fill="currentColor" stroke="none"/><path d="M5.2 20.1h13.6" opacity=".6"/>',
					container: '<path d="M12 3.6 20 8v7.6L12 20.4 4 15.6V8z"/><path d="M4 8 12 12.4 20 8M12 12.4v8"/><path d="M16.5 5.6c.3 1.2.7 1.6 1.9 1.9-1.2.3-1.6.7-1.9 1.9-.3-1.2-.7-1.6-1.9-1.9 1.2-.3 1.6-.7 1.9-1.9z" fill="currentColor" stroke="none" opacity=".8"/>',
					usage: '<path d="M5.5 20V14M10.5 20V9.8M15.5 20V6M20.5 20V3.5" stroke-width="2.1"/><circle cx="5.5" cy="12.5" r="1.4"/><circle cx="10.5" cy="8" r="1.4"/><circle cx="15.5" cy="4.4" r="1.4"/><path d="M19.2 8.4c.2.9.5 1.2 1.4 1.4-.9.2-1.2.5-1.4 1.4-.2-.9-.5-1.2-1.4-1.4.9-.2 1.2-.5 1.4-1.4z" fill="currentColor" stroke="none"/>',
					sources: '<path d="M12 3.8 4.5 8 12 12.2 19.5 8z"/><path d="M4.5 12.1 12 16.3l7.5-4.2"/><path d="M4.5 16.1 12 20.2l7.5-4.1"/><circle cx="12" cy="8" r="1.5" stroke-width="1.3"/><path d="M12 6.5a1.5 1.5 0 0 0 0 3z" fill="currentColor" stroke="none"/>',
					skills: '<path d="M11.4 3.5c.9 4.4 2.3 5.8 6.7 6.7-4.4.9-5.8 2.3-6.7 6.7-.9-4.4-2.3-5.8-6.7-6.7 4.4-.9 5.8-2.3 6.7-6.7z"/><path d="M18 14.6c.3 1.8.8 2.3 2.6 2.6-1.8.4-2.3.9-2.6 2.7-.4-1.8-.9-2.3-2.7-2.7 1.8-.3 2.3-.8 2.7-2.6z"/><circle cx="5.8" cy="17.8" r="1.2" fill="currentColor" stroke="none"/>',
					requests: '<path d="M3.3 12.5c2.6 0 5.1-.1 7.7-.2.8-2.2 1.7-4.3 2.8-6.3 1.1 3.1 2 6.2 2.8 9.3.7-1.8 1.4-3.5 2.2-5.1 1.1.1 2.2.4 3.2.9"/><path d="M4.8 17.2c3.4.9 7.4.8 11.8-.3" opacity=".45"/><circle cx="18.2" cy="12.2" r="1" fill="currentColor" stroke="none"/>',
					feedback: '<path d="M6 4.8h12a2.7 2.7 0 0 1 2.7 2.7v6.4a2.7 2.7 0 0 1-2.7 2.7h-6.2L7.5 19.8v-3.2H6a2.7 2.7 0 0 1-2.7-2.7V7.5A2.7 2.7 0 0 1 6 4.8z"/><path d="M14.2 8.2a3 3 0 1 1-3.5 4.2 2.4 2.4 0 0 0 3.5-4.2z" fill="currentColor" stroke="none"/><circle cx="8" cy="9.1" r=".9" fill="currentColor" stroke="none"/><circle cx="16.4" cy="12.2" r=".7" fill="currentColor" stroke="none"/>',
					network: '<circle cx="12" cy="12" r="8.2" stroke-dasharray="2.2 2.4"/><path d="m7 8 5-2 5 3-2 5-5 2-3-4z" fill="none"/><circle cx="12" cy="6" r="1.1" fill="currentColor" stroke="none"/><circle cx="17" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="16" r="1" fill="currentColor" stroke="none"/><circle cx="7" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="11.5" r="1.3" fill="currentColor" stroke="none"/>',
				}
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
