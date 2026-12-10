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
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
