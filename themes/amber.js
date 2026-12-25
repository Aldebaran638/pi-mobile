// 内置主题外置文件: amber。原为 web/app.js 的 BUILTIN_THEME_PLUGINS 成员,
// 现按「一主题一文件」外置; app.js 启动时经 PI_THEME_PLUGINS_QUEUE 统一注册(含划走隐藏/会话内找回)。
(() => {
	const plugin = {
			id: "amber",
			widgets: { thinkSelector: "arc" },
			name: "琥珀",
			swatch: "#f59e0b",
			tokens: {
				dark: {
					"--accent": "#f59e0b",
					"--accent-strong": "#d97706",
					"--pi-spark": "#fde68a",
					"--accent-bg": "#2b1f0b",
					"--accent-ink": "#1a1002",
					"--accent-soft": "rgba(245, 158, 11, 0.16)"
				},
				light: {
					"--accent": "#b45309",
					"--accent-strong": "#d97706",
					"--pi-spark": "#f59e0b",
					"--accent-bg": "#fef3dc",
					"--accent-ink": "#ffffff",
					"--accent-soft": "rgba(180, 83, 9, 0.12)"
				}
			},
			icons: {
				ui: {
					// 侧栏应用图标：amber 风格的九个入口
					lab: '<path d="M9.2 4h5.6M10.4 4v5c0 1-4.6 4.8-4.6 8.3A3.9 3.9 0 0 0 9.7 21h4.6a3.9 3.9 0 0 0 3.9-3.7c0-3.5-4.6-7.3-4.6-8.3V4"/><circle cx="12" cy="15.8" r="2.1"/><circle cx="15.6" cy="17.8" r=".8" fill="currentColor" stroke="none"/>',
					cockpit: '<path d="M4 17.2a8 8 0 0 1 16 0"/><path d="M12 16.4 16.2 9.5"/><circle cx="12" cy="16.5" r="1.6" fill="currentColor" stroke="none"/><path d="M5.4 20h13.2"/><circle cx="6.2" cy="11.4" r=".9" fill="currentColor" stroke="none"/>',
					container: '<rect x="4.2" y="4.8" width="15.6" height="14.4" rx="3.2"/><path d="M4.6 9.4h14.8M9.2 4.8v14.4"/><circle cx="14.8" cy="14.6" r="1.25" fill="currentColor" stroke="none"/>',
					usage: '<path d="M4 20h16"/><rect x="5" y="13.2" width="3.2" height="6.8" rx="1.6"/><rect x="10.4" y="9" width="3.2" height="11" rx="1.6"/><rect x="15.8" y="4.8" width="3.2" height="15.2" rx="1.6"/>',
					sources: '<rect x="7" y="4" width="13" height="4" rx="2"/><rect x="4" y="9.6" width="16" height="4.2" rx="2"/><rect x="5" y="15.4" width="14" height="4.6" rx="2.2"/><circle cx="8" cy="17.7" r=".85" fill="currentColor" stroke="none"/>',
					skills: '<path d="M12 3.6c.7 4.4 2 5.8 6.4 6.5-4.4.8-5.7 2.1-6.4 6.5-.8-4.4-2-5.7-6.4-6.5 4.4-.7 5.7-2.1 6.4-6.5z"/><circle cx="17.2" cy="17.2" r="2.1"/><circle cx="6.4" cy="18.2" r="1.1" fill="currentColor" stroke="none"/>',
					requests: '<rect x="3" y="4" width="18" height="16" rx="4.5"/><path d="M5.5 12.6c1.5-.2 2.8-.1 4.1.2l1.7-4.2 2.8 8 1.8-4.1h2.6"/><circle cx="18.3" cy="12.4" r=".8" fill="currentColor" stroke="none"/>',
					feedback: '<path d="M6 4.8h12a2.8 2.8 0 0 1 2.8 2.8v6.6a2.8 2.8 0 0 1-2.8 2.8h-6.2L7.6 20v-3H6a2.8 2.8 0 0 1-2.8-2.8V7.6A2.8 2.8 0 0 1 6 4.8z"/><circle cx="8" cy="10.8" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="10.8" r="1.1" fill="currentColor" stroke="none"/><circle cx="16" cy="10.8" r="1.1" fill="currentColor" stroke="none"/>',
					network: '<circle cx="12" cy="12" r="8.2"/><ellipse cx="12" cy="12" rx="3.7" ry="8.2"/><path d="M3.8 9.6h16.4M3.8 14.4h16.4"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
				}
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
