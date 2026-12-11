import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const assets = [
  'manifest.json',
  'sidepanel.html',
  'sidepanel.css',
  'workspace.html',
  'workspace.css',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
  ...readdirSync(join(root, 'icons/providers')).filter(name => /\.(svg|png|ico)$/.test(name) || name === 'LICENSE')
    .map(name => `icons/providers/${name}`)
]
const scripts = ['background.js', 'sidepanel.js', 'workspace.js', 'ai-frame.js', 'page-extractor.js']

for (const file of [...assets, ...scripts]) {
  if (!existsSync(join(root, file))) throw new Error(`缺少 ${file}`)
}

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3 || manifest.side_panel?.default_path !== 'sidepanel.html' ||
    manifest.background?.service_worker !== 'background.js') {
  throw new Error('清单无效')
}

rmSync(dist, { recursive: true, force: true })
for (const file of assets) {
  const target = join(dist, file)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(join(root, file), target)
}
mkdirSync(join(dist, 'licenses'), { recursive: true })
copyFileSync(join(root, 'node_modules/@mozilla/readability/LICENSE.md'), join(dist, 'licenses/mozilla-readability.txt'))

await build({
  entryPoints: scripts.map(file => join(root, file)),
  outdir: dist,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome114',
  minify: true,
  sourcemap: false,
  legalComments: 'none'
})
