# 网页 AI 侧边栏工程化设计

## 目标与范围

将现有 `web-ai-sidebar/` 做成当前仓库内独立的 Manifest V3 浏览器插件工程，可构建出 Edge/Chrome 可加载目录和 ZIP。保留豆包、DeepSeek 嵌入及“引用当前页”附件功能。本阶段不实现一个问题交给多个 AI 回答；后续在此工程中扩展。

## 工程结构

- `web-ai-sidebar/` 保留现有源码和简洁 README，新增独立 `package.json` 与少量构建脚本。
- 沿用主项目现有气泡图标，复制所需尺寸到独立工程并写入扩展清单。
- `npm run build` 校验清单及源码文件，复制运行所需文件到 `web-ai-sidebar/dist/`；不改变插件运行逻辑。
- `npm run package` 基于构建目录生成 `web-ai-sidebar/web-ai-sidebar.zip`，ZIP 根目录直接包含 `manifest.json`。
- 产物由现有仓库 `.gitignore` 排除。根目录原有 React/Vite 插件及构建脚本保持独立。

## 数据流与扩展点

侧边栏加载 AI iframe；用户勾选引用后，扩展读取当前标签页正文，将文本经 `postMessage` 发给注入 AI iframe 的脚本，以文本附件加入网页聊天。后续“一问多答”可沿用站点配置和消息桥接，另行设计提问发送及回答收集；本次不预设两家网站的私有接口。

## 错误与验证

构建缺文件或清单无效时直接失败，不输出成功 ZIP。验证包含脚本语法、构建产物文件清单、ZIP 内容与本地浏览器加载。嵌入和附件依赖第三方网页结构，打包成功不代表将来的网站兼容性或扩展商店审核通过。
