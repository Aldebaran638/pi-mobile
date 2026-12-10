// 内置主题外置文件: emerald。原为 web/app.js 的 BUILTIN_THEME_PLUGINS 成员,
// 现按「一主题一文件」外置; app.js 启动时经 PI_THEME_PLUGINS_QUEUE 统一注册(含划走隐藏/会话内找回)。
(() => {
	const plugin = {
			id: "emerald",
			widgets: { thinkSelector: "bars" },
			name: "森翠",
			swatch: "#34d399",
			tokens: {
				dark: {
					"--accent": "#34d399",
					"--accent-strong": "#10b981",
					"--pi-spark": "#6ee7b7",
					"--accent-bg": "#0f2922",
					"--accent-ink": "#041a13",
					"--accent-soft": "rgba(52, 211, 153, 0.16)"
				},
				light: {
					"--accent": "#0f766e",
					"--accent-strong": "#0d9488",
					"--pi-spark": "#14b8a6",
					"--accent-bg": "#e4f5f2",
					"--accent-ink": "#ffffff",
					"--accent-soft": "rgba(15, 118, 110, 0.12)"
				}
			},
			animations: {
				fabIdle: "#chat-fab.st-idle svg { animation: pi-emerald-float 3.6s ease-in-out infinite; } @keyframes pi-emerald-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-2.5px); } }"
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
