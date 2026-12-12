# 多 AI 工作台

- 用途：在 Edge 侧栏使用豆包、元宝和 Kimi。DeepSeek、ChatGPT 和千问可从侧栏打开原站。选中文字后，右键“解释选中文字并发送给侧栏 AI”可发给当前已就绪的豆包、元宝或 Kimi。遇到登录限制或仅支持原站的平台时，可以复制问题和原文。右键“框选截图”后可直接在原网页拖选。侧栏仅预览选区，豆包支持发送，其他平台可复制截图。引用当前网页时先预览，点击添加后才交给所选平台。
- 技术栈：Manifest V3、Side Panel API、JavaScript、Mozilla Readability、esbuild、Node.js 20+。
- 本地启动：执行 `npm ci && npm run build`。在 `edge://extensions` 开启开发人员模式，加载 `dist/`。
- 环境变量：无。
- 部署：执行 `npm run package` 生成 `web-ai-sidebar.zip`，用于 Partner Center 上传。
