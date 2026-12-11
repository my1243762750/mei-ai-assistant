# 多 AI 工作台

- 用途：在 Edge 侧栏使用豆包、元宝和 Kimi。DeepSeek、ChatGPT 和千问可从侧栏打开原站。右键“用 AI 解释选中文字”可核对原文和提问，再填入豆包或元宝，也可复制。引用当前网页时先预览，点击添加后才交给所选平台。
- 技术栈：Manifest V3、Side Panel API、JavaScript、Mozilla Readability、esbuild、Node.js 20+。
- 本地启动：执行 `npm ci && npm run build`。在 `edge://extensions` 开启开发人员模式，加载 `dist/`。
- 环境变量：无。
- 部署：执行 `npm run package` 生成 `web-ai-sidebar.zip`，用于 Partner Center 上传。
