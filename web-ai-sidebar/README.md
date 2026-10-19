# 网页 AI 侧边栏

- 用途：在 Chrome/Edge 侧边栏切换内置及自定义 AI 平台，引用当前页；工作台内置 10 个平台，支持定向群发、平台组合、布局与聚焦、粘贴/拖入附件、本地任务记录与 Markdown 导出；新增平台需实测登录、发送和附件兼容性。
- 技术栈：Manifest V3、Chrome Side Panel API、原生 HTML/CSS/JavaScript、esbuild、Node.js 20+。
- 本地启动：执行 `npm install && npm run build`；在 `chrome://extensions` 或 `edge://extensions` 启用开发者模式，加载 `dist/`，点击插件图标。修改后重新构建并在扩展管理页重新加载。
- 环境变量：无。
- 部署方式：执行 `npm run package` 生成 `web-ai-sidebar.zip`；可提交浏览器扩展商店或本地加载 `dist/`。
