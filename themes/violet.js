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
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
