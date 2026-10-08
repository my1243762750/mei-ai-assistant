import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const files = [
  'manifest.json',
  'background.js',
  'sidepanel.html',
  'sidepanel.css',
  'sidepanel.js',
  'ai-frame.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png'
]

for (const file of files) {
  if (!existsSync(join(root, file))) throw new Error(`缺少 ${file}`)
}

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3 || manifest.side_panel?.default_path !== 'sidepanel.html') {
  throw new Error('清单无效')
}

for (const file of files.filter(file => file.endsWith('.js'))) {
  execFileSync(process.execPath, ['--check', join(root, file)])
}

rmSync(dist, { recursive: true, force: true })
for (const file of files) {
  const target = join(dist, file)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(join(root, file), target)
}
