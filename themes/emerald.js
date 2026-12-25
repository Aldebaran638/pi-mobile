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
			},
			icons: {
				ui: {
					// 侧栏应用图标：emerald 风格的九个入口
					lab: '<path d="M9.4 3.8h5.2M10.5 3.8v5.1C8.3 11.4 5 14 5 17.1A3.9 3.9 0 0 0 8.9 21h6.2a3.9 3.9 0 0 0 3.9-3.9c0-3.1-3.3-5.7-5.5-8.2V3.8"/><path d="M8.1 14.8c2.6 1.4 5.3-.7 7.9.3"/><path d="M16.8 15.2c1.7-1.2 2.6-2.8 2.6-4.7-1.9.1-3.5 1.1-4.4 2.9" fill="currentColor" fill-opacity=".18"/>',
					cockpit: '<path d="M4 17.3c.4-4.4 3.7-8 8.1-8 3.9 0 7 2.8 7.6 6.7"/><path d="M12 16.7c1.8-2.7 3.6-4.7 5.8-6.4"/><circle cx="12" cy="16.8" r="1.5" fill="currentColor" stroke="none"/><path d="M5 20.1c3.8-.6 7.9-.6 12.8.1" stroke-dasharray="2.4 2.2"/>',
					container: '<path d="M12 3.6 20 8.2v7.4L12 20.4 4 15.6V8.2z"/><path d="M4 8.2 12 12.5l8-4.3M12 12.5v7.9"/><path d="M8.1 6 16 10.4" opacity=".55"/><path d="M16 15.1 18.9 13" opacity=".55"/>',
					usage: '<path d="M6.4 20V13.2l2.7 2.3V20M11.4 20V8.9l2.7 2.4V20M16.4 20V4.6l2.7 2.5V20"/><path d="M4 20h16"/>',
					sources: '<path d="M12 3.8 5 7.6l7 3.7 7-3.7z"/><path d="M5 11.8c2.2 1.2 4.4 2.4 7 3.8 2.5-1.4 4.7-2.6 7-3.8"/><path d="M5 15.9c2.2 1.2 4.4 2.4 7 3.8 2.5-1.4 4.7-2.6 7-3.8"/><path d="M12 8.1v3.1" opacity=".65"/>',
					skills: '<path d="M12 3.4c.9 4.3 2.2 5.8 6.6 6.6-4.4.8-5.7 2.3-6.6 6.6-.9-4.3-2.2-5.8-6.6-6.6 4.4-.8 5.7-2.3 6.6-6.6z"/><path d="M12 3.4v16.4M5.4 10h13.2" opacity=".4"/><circle cx="17.8" cy="17.5" r="1.9"/><circle cx="6.2" cy="18.1" r="1" fill="currentColor" stroke="none"/>',
					requests: '<path d="M3.4 12.8c2.1-.1 4.2-.1 6.3.1.7-2.1 1.5-4.1 2.5-6 1 3 1.8 6.1 2.6 9.2.6-1.7 1.2-3.4 2-5 1.4.1 2.7.4 3.8 1"/><path d="M5 17.5c3.8 1.1 8.3 1 14-.4" opacity=".45"/><circle cx="18.1" cy="12.3" r="1" fill="currentColor" stroke="none"/>',
					feedback: '<path d="M6.4 4.8h11.2A2.6 2.6 0 0 1 20 7.4v6.2a2.6 2.6 0 0 1-2.4 2.6l-2.1.1-3.8 2.9v-2.9H6.4A2.6 2.6 0 0 1 4 13.8V7.4a2.6 2.6 0 0 1 2.4-2.6z"/><path d="M8 8.5c2.6-.3 5.3-.3 8 .1M8.1 11.5c1.8-.2 3.6-.2 5.4.1"/><path d="M18.4 17.2c.8-.6 1.2-1.4 1.3-2.4" opacity=".5"/>',
					network: '<circle cx="12" cy="12" r="8.2"/><path d="M4 12h16M12 3.8c-2.4 2.3-3.6 5.1-3.6 8.2s1.2 5.9 3.6 8.2c2.4-2.3 3.6-5.1 3.6-8.2S14.4 6.1 12 3.8z"/><path d="M7.2 7.2c3 .9 6.6.8 9.6-.2M7.2 16.8c3-1 6.1-1.1 9.6-.2" opacity=".55"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
				}
			}
		};
	(window.PI_THEME_PLUGINS_QUEUE = window.PI_THEME_PLUGINS_QUEUE || []).push(plugin);
})();
