# 最终交付格式：一个 `theme.js` 文件

请直接回传一个名为 **`theme.js`** 的 UTF-8 JavaScript 源文件，供用户下载。无须把参考源码、文档或检查器打包回传，也不要只给补丁、JSON 配置、解释文字或 Markdown 代码块。检查结果可以在回复里另附，不写进文件。若平台不能提供文件下载，再给一个完整代码块，明确让用户原样保存为 `theme.js`。

`theme.js` 是在 π Mobile 的 `app.js` **之后**加载的传统浏览器脚本，不是 ES 模块；无 `import` / `export`、无第三方依赖、无外链素材。文件只定义一个插件，先验证再注册，不自动激活。使用小写 ASCII `id`（如 `cold-archive`），`name` 为用户可见名称。下面结构可直接用作起点，包内 `theme.js` 也是可运行模板：

```js
(() => {
  const plugin = {
    id: "cold-archive",
    name: "冷战档案",
    tokens: { common: {}, dark: {}, light: {} },
    icons: {},
  };
  const engine = window.PiThemeEngine;
  const { valid, errors } = engine.validate(plugin);
  if (!valid) throw new Error(errors.join("\n"));
  engine.register(plugin);
})();
```

**交付前自检：** `node --check theme.js` 无报错；`PiThemeEngine.validate(plugin)` 无错误和警告；本地加载后主题能出现在列表，切换深浅模式均正常。编辑包的 `theme-source.json` 只是参考：要保留的运动钩子应写成 JS 函数，不能把 `{ "source": "…" }` 复制到成品里。
