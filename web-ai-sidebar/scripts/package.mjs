import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'

const root = fileURLToPath(new URL('../', import.meta.url))
const zipPath = join(root, 'web-ai-sidebar.zip')
const files = [
  'manifest.json',
  'background.js',
  'sidepanel.html',
  'sidepanel.css',
  'sidepanel.js',
  'workspace.html',
  'workspace.css',
  'workspace.js',
  'ai-frame.js',
  'page-extractor.js',
  'licenses/mozilla-readability.txt',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
  ...readdirSync(join(root, 'icons/providers')).filter(name => /\.(svg|png|ico)$/.test(name) || name === 'LICENSE')
    .map(name => `icons/providers/${name}`)
]

rmSync(zipPath, { force: true })
execFileSync(process.execPath, [join(root, 'scripts/build.mjs')])

const entries = Object.fromEntries(files.map(file => [
  file,
  new Uint8Array(readFileSync(join(root, 'dist', file)))
]))
const archive = zipSync(entries, { level: 6 })
const archivedFiles = Object.keys(unzipSync(archive)).sort()
if (archivedFiles.join() !== files.sort().join()) throw new Error('ZIP 内容不完整')

writeFileSync(zipPath, archive)
