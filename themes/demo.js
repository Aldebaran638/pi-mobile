// 演示主题: 一套明显不同的图标, 证明主题机制可用。
// 只覆盖想换的 —— 没写的自动用内置默认 (deep merge)。
// 在 index.html 里加载本文件即启用; 删掉那行 = 回到内置默认。
window.PI_THEME = {
	name: "演示",
	icons: {
		tool: {
			// 执行命令: 终端窗口 (默认是 >_ )
			bash: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m7 10 3 2-3 2M12.5 14.5h4"/>',
			// 编辑: 滑块/调节 (默认是扳手)
			edit: '<path d="M4 8h16M4 16h16"/><circle cx="14" cy="8" r="2.6"/><circle cx="9" cy="16" r="2.6"/>',
			// 写文件: 十字加号 (默认是文件+)
			write: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
			// 搜索: 带刻度的放大镜 (默认是普通放大镜)
			grep: '<circle cx="11" cy="11" r="6.5"/><path d="M11 7.5v3.5l2.5 1.5M19.8 19.8l-3.6-3.6"/>'
		},
		// π 核: 直线几何 π (默认是带弧的 π)
		pi: "M9 15h30M15 15v21M33 15v21",
		// 发送: 纸飞机 (默认是上箭头)
		send: '<path d="M21 4 3.5 10.5l6 2.5 2.5 6L21 4z"/><path d="m9.5 13 11.5-9"/>',
		// 压缩: 向中心收缩 (默认是四角展开)
		compact: '<path d="M12 3.5v6M12 14.5v6M3.5 12h6M14.5 12h6"/>',
		// 指令模式 mode-0: 终端窗口 (默认是 >_ )
		bang: {
			m0: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="m8 10 2.5 2L8 14M13 14.5h3"/>'
		},
		// 文件类型图标(下载组件): 只覆盖想换的分类, 其余用内置默认。
		// image: 同心环 + 中心点(替换默认的相框山峦)
		file: {
			image: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
			// code: 双花括号(替换默认的 </>)
			code: '<path d="M9 5.5C7 5.5 7.5 8 7.5 9.5S7 12.5 5 12.5c2 0 2.5 1.5 2.5 3S7 18.5 9 18.5"/><path d="M15 5.5c2 0 1.5 2.5 1.5 4s.5 3 2.5 3c-2 0-2.5 1.5-2.5 3s.5 3-1.5 3"/>'
		}
	},
	// 动态效果: 主题注入的自定义 CSS。这里给文件图标加一个缓慢自转的动效,
	// 证明"不只是换图标, 连动画效果也能被主题替换"。
	css: ""
		+ "@keyframes piFileSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }\n"
		+ ".file-dl svg.file-ic { animation: piFileSpin 9s linear infinite; transform-origin: center; }\n"
		+ ".file-dl:hover svg.file-ic { animation-duration: 1.4s; }"
};
