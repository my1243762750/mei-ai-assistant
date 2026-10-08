# 网页 AI 侧边栏

- 用途：在 Chrome/Edge 侧边栏切换豆包和 DeepSeek 网页版；勾选“引用当前页”后，经当前网站授权，将网页文字作为文本附件加入 AI 对话，由用户确认发送。DeepSeek 的嵌入请求会移除 CSP 响应头。
- 技术栈：Manifest V3、Chrome Side Panel API、原生 HTML/CSS/JavaScript。
- 本地启动：打开 `chrome://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，选中本目录，然后点击插件图标；修改后在扩展管理页重新加载。
- 环境变量：无。
- 部署方式：将本目录打包为 ZIP 后提交浏览器扩展商店；也可直接本地加载。
