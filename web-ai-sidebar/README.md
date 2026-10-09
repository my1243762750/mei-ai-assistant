# 网页 AI 侧边栏

- 用途：在 Chrome/Edge 侧边栏使用豆包、DeepSeek；工作台可选择多个 AI 网页、添加自定义平台，并向授权的平台一键发送问题；侧边栏仍支持“引用当前页”。
- 技术栈：Manifest V3、Chrome Side Panel API、原生 HTML/CSS/JavaScript、esbuild、Node.js 20+。
- 本地启动：执行 `npm install && npm run build`；在 `chrome://extensions` 或 `edge://extensions` 启用开发者模式，加载 `dist/`，点击插件图标。修改后重新构建并在扩展管理页重新加载。
- 环境变量：无。
- 部署方式：执行 `npm run package` 生成 `web-ai-sidebar.zip`；可提交浏览器扩展商店或本地加载 `dist/`。
