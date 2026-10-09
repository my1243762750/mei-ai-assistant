# 网页 AI 侧边栏

- 用途：在 Chrome/Edge 侧边栏切换豆包和 DeepSeek 网页版；“引用当前页”可将网页文字作为附件加入单站对话。多 AI 工作台在独立标签页中向两站分别提交同一问题。DeepSeek 的嵌入请求会移除 CSP 响应头。
- 技术栈：Manifest V3、Chrome Side Panel API、原生 HTML/CSS/JavaScript、esbuild、Node.js 20+。
- 本地启动：执行 `npm install && npm run build`；在 `chrome://extensions` 或 `edge://extensions` 启用开发者模式，加载 `dist/`，点击插件图标。修改后重新构建并在扩展管理页重新加载。
- 环境变量：无。
- 部署方式：执行 `npm run package` 生成 `web-ai-sidebar.zip`；可提交浏览器扩展商店或本地加载 `dist/`。
