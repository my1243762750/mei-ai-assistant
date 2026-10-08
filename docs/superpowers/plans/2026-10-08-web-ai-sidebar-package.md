# 网页 AI 侧边栏打包实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将现有独立侧边栏插件构建为可加载目录和 ZIP，并沿用 Mei 图标。

**Architecture:** 在 `web-ai-sidebar/` 增加独立 npm 工程；Node 脚本验证并复制静态扩展文件，`fflate` 生成 ZIP。现有运行代码不改，主项目构建不改。

**Tech Stack:** Node.js 20+、Manifest V3、原生 JavaScript、fflate 0.8.3。

**Spec:** `docs/superpowers/specs/2026-10-08-web-ai-sidebar-package-design.md`

## Global Constraints

- 只处理 `web-ai-sidebar/`；保留现有豆包、DeepSeek 和引用网页行为。
- 不实现一问多答，不新增测试文件，README 只写用途、技术栈、本地启动、环境变量、部署方式。
- 构建输出为 `web-ai-sidebar/dist/`，ZIP 为 `web-ai-sidebar/web-ai-sidebar.zip`；两者已被根 `.gitignore` 排除。
- `web-ai-sidebar` 是独立 npm 工程，不依赖根项目的安装结果。

## Review Focus

- 缺少必需源码或图标：构建失败，不留下新产物。
- 清单不是 Manifest V3 或入口文件错误：构建失败。
- JS 语法错误：构建失败。
- ZIP 根目录缺 `manifest.json` 或遗漏图标：打包验证失败。
- 重复打包：ZIP 文件清单稳定，不混入 README、依赖或旧产物。

---

### Task 1: 独立构建与图标

**Files:** Create `web-ai-sidebar/package.json`, `web-ai-sidebar/scripts/build.mjs`, `web-ai-sidebar/icons/icon16.png`, `icon48.png`, `icon128.png`; modify `web-ai-sidebar/manifest.json`.

**Interfaces:** `npm run build` 生成 `dist/`；供 Task 2 的打包脚本使用。

- [ ] **Step 1:** 复制 `public/icons/icon16.png`、`icon48.png`、`icon128.png` 到 `web-ai-sidebar/icons/`；清单增加对应 `icons` 映射。
- [ ] **Step 2:** 创建独立 `package.json` 并运行 `npm install` 生成锁文件：

```json
{"name":"web-ai-sidebar","version":"0.1.0","private":true,"type":"module","engines":{"node":">=20"},"scripts":{"build":"node scripts/build.mjs","package":"node scripts/package.mjs"},"devDependencies":{"fflate":"0.8.3"}}
```

- [ ] **Step 3:** `build.mjs` 固定资产清单并先校验后复制；脚本按以下结构实现：

```js
const files = ['manifest.json', 'background.js', 'sidepanel.html', 'sidepanel.css', 'sidepanel.js', 'ai-frame.js', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']
for (const file of files) if (!existsSync(join(root, file))) throw new Error(`缺少 ${file}`)
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3 || manifest.side_panel?.default_path !== 'sidepanel.html') throw new Error('清单无效')
for (const file of files.filter(file => file.endsWith('.js'))) execFileSync(process.execPath, ['--check', join(root, file)])
rmSync(join(root, 'dist'), { recursive: true, force: true })
for (const file of files) { mkdirSync(dirname(join(root, 'dist', file)), { recursive: true }); copyFileSync(join(root, file), join(root, 'dist', file)) }
```
- [ ] **Step 4:** 运行 `npm run build`，核对 `dist/` 恰有上述九个文件；临时移走一个图标执行构建，确认失败，再恢复图标并重建。
- [ ] **Step 5:** 只暂存本任务文件并提交 `build: make web AI sidebar independently buildable`。

### Task 2: ZIP 打包与交付说明

**Files:** Create `web-ai-sidebar/scripts/package.mjs`; modify `web-ai-sidebar/README.md`.

**Interfaces:** `npm run package` 先移除旧 ZIP、调用 Task 1 构建，再以 `fflate.zipSync` 写出 ZIP；任何验证失败不留下成功 ZIP。

- [ ] **Step 1:** `package.mjs` 删除旧 ZIP、构建、逐项装入压缩包并验证后写盘：

```js
rmSync(zipPath, { force: true })
execFileSync(process.execPath, [join(root, 'scripts/build.mjs')])
const files = ['manifest.json', 'background.js', 'sidepanel.html', 'sidepanel.css', 'sidepanel.js', 'ai-frame.js', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']
const entries = Object.fromEntries(files.map(file => [file, new Uint8Array(readFileSync(join(root, 'dist', file)))]))
const archive = zipSync(entries, { level: 6 })
if (Object.keys(unzipSync(archive)).sort().join() !== files.sort().join()) throw new Error('ZIP 内容不完整')
writeFileSync(zipPath, archive)
```
- [ ] **Step 2:** README 的本地启动改为 `npm install`、`npm run build`、浏览器加载 `dist/`；部署方式改为 `npm run package` 得到 ZIP；其余内容保持简洁。
- [ ] **Step 3:** 运行 `npm run package` 两次，比对两次 ZIP 条目一致；用系统解压列表核对根目录的清单与图标；在 Edge/Chrome 扩展管理页加载 `dist/`，确认侧边栏可打开。
- [ ] **Step 4:** 只暂存本任务文件并提交 `build: package web AI sidebar as zip`。
