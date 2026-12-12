import { setupRegionCapture } from './src/region-capture.js'
import { prepareFrame, providers, externalProviders, hostPattern, selectionSenders } from './src/providers.js'
import { icon, iconButton } from './src/ui-icons.js'
import { providerLogo } from './src/provider-logos.js'

const picker = document.getElementById('site-picker')
const menu = document.getElementById('site-menu')
menu.addEventListener('pointerdown', event => {
  if (event.target !== menu || event.button !== 0) return
  const { left, right, top, bottom } = menu.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    event.preventDefault()
    menu.close()
  }
})
const list = document.getElementById('site-list')
const main = document.querySelector('main')
const errorBox = document.getElementById('error')
const openSite = document.getElementById('open-site')
const siteHint = document.getElementById('site-hint')
let loadTimer
const siteFrames = new Map([['doubao', document.getElementById('site-frame')]])
const readyFrames = new WeakSet()
window.addEventListener('message', event => {
  const frame = [...siteFrames.values()].find(frame => event.source === frame.contentWindow &&
    frame.hasAttribute('src') && event.origin === new URL(frame.src).origin)
  if (!frame) return
  if (event.data?.type === 'mei-ai-ready') {
    readyFrames.add(frame)
    if (frame === siteFrames.get(currentSite.id) && !frame.hidden) {
      clearTimeout(loadTimer)
      errorBox.hidden = true
      siteHint.hidden = true
    }
  }
  else if (event.data?.type === 'mei-ai-unready') readyFrames.delete(frame)
})
const allSites = [...providers, ...externalProviders]
let currentSite = providers[0]
let switchId = 0
let prepareQueue = Promise.resolve()
iconButton(openSite, 'external', '在新标签打开当前平台')
function renderPicker() {
  const name = document.createElement('span')
  name.className = 'picker-name'
  name.textContent = currentSite.name
  picker.replaceChildren(providerLogo(currentSite), name, icon('chevron'))
  picker.setAttribute('aria-label', '切换平台，当前为 ' + currentSite.name)
  openSite.href = currentSite.url
  list.replaceChildren()
  for (const provider of allSites) {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-current', String(provider.id === currentSite.id))
    const label = document.createElement('span')
    label.textContent = provider.name
    if (provider.mode === 'external') button.title = '仅限原网站'
    button.append(providerLogo(provider), label)
    button.addEventListener('click', () => selectSite(provider, true))
    list.append(button)
  }
}

function showError(message) {
  const title = document.createElement('strong')
  title.textContent = currentSite.name + ' 暂时无法显示'
  const detail = document.createElement('span')
  detail.textContent = message
  const siteLink = document.createElement('a')
  siteLink.href = currentSite.url
  siteLink.target = '_blank'
  siteLink.rel = 'noopener noreferrer'
  siteLink.textContent = '打开原网站'
  errorBox.replaceChildren(icon('panels'), title, detail, siteLink)
  errorBox.hidden = false
}

function closeMenu() {
  if (menu.open) menu.close()
}

async function selectSite(provider, requestPermission = false) {
  const sequence = ++switchId
  clearTimeout(loadTimer)
  currentSite = provider
  closeMenu()
  renderPicker()
  errorBox.hidden = true
  siteHint.hidden = true
  for (const frame of siteFrames.values()) frame.hidden = true
  if (provider.mode === 'external') {
    showError('请在原网站继续对话。')
    await chrome.storage.local.set({ sidepanelProviderId: provider.id })
    return
  }
  try {
    if (provider.id !== 'doubao') {
      const origin = hostPattern(provider.url)
      const granted = requestPermission
        ? await chrome.permissions.request({ origins: [origin] })
        : await chrome.permissions.contains({ origins: [origin] })
      if (sequence !== switchId) return
      if (!granted) throw new Error('请授权此网站后重试')
      prepareQueue = prepareQueue.catch(() => {}).then(() => prepareFrame(provider))
      await prepareQueue
    }
    if (sequence !== switchId) return
    let frame = siteFrames.get(provider.id)
    if (!frame) {
      frame = document.createElement('iframe')
      frame.id = 'frame-' + provider.id
      frame.title = provider.name + ' 网页版'
      frame.src = provider.url
      siteFrames.set(provider.id, frame)
      main.insertBefore(frame, errorBox)
    }
    if (!frame.hasAttribute('src')) frame.src = provider.url
    frame.hidden = false
    if (!readyFrames.has(frame)) {
      loadTimer = setTimeout(() => {
        if (sequence !== switchId || readyFrames.has(frame)) return
        siteHint.hidden = false
      }, 15000)
    }
    await chrome.storage.local.set({ sidepanelProviderId: provider.id })
  } catch (error) {
    if (sequence === switchId) showError(error.message || '请检查站点权限')
  }
}

picker.addEventListener('click', () => {
  if (menu.open) return closeMenu()
  menu.showModal()
  picker.setAttribute('aria-expanded', 'true')
})
menu.addEventListener('close', () => {
  if (!menu.open) picker.setAttribute('aria-expanded', 'false')
})

async function initializeSites() {
  const stored = await chrome.storage.local.get({ sidepanelProviderId: 'doubao' })
  renderPicker()
  const selected = allSites.find(provider => provider.id === stored.sidepanelProviderId)
  await selectSite(selected || providers[0])
}

const sitesInitialized = initializeSites().catch(() => selectSite(providers[0]))

function requestAi(frame, type, payload) {
  const responseType = type + '-result'
  if (frame?.hidden || !frame?.hasAttribute('src') || !readyFrames.has(frame)) throw new Error('AI 页面尚未就绪，请等待加载并确认已登录后重试')

  const requestId = crypto.randomUUID()
  const origin = new URL(frame.src).origin
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onResult)
      const error = new Error('未能确认操作结果，请检查 AI 页面')
      error.uncertain = true
      reject(error)
    }, type === 'mei-ai-prepare-screenshot' ? 22000 : 10000)
    function onResult(event) {
      if (event.source !== frame.contentWindow || event.origin !== origin ||
          event.data?.type !== responseType || event.data.requestId !== requestId) return
      clearTimeout(timeout)
      window.removeEventListener('message', onResult)
      if (event.data.success) resolve(event.data)
      else {
        const error = new Error(event.data.error || '此 AI 页面没有找到文件上传入口')
        reject(error)
      }
    }
    window.addEventListener('message', onResult)
    frame.contentWindow.postMessage({ type, requestId, ...payload }, origin)
  })
}

const selectionFeedback = document.getElementById('selection-feedback')
const selectionStatus = document.getElementById('selection-status')
const copySelection = document.getElementById('copy-selection')
const removeSelection = document.getElementById('remove-selection')
let selection
let selectionWindowId
iconButton(removeSelection, 'close', '关闭选区提示')

function showSelectionStatus(message, canCopy = false) {
  selectionStatus.textContent = message
  copySelection.hidden = !canCopy
}

function showSelection(item) {
  if (item && item.id === selection?.id) return
  selection = item
  selectionFeedback.hidden = !item
  if (!item) return
  closeMenu()
  if (item.send === 'pending') {
    showSelectionStatus('正在准备发送…')
    void sendSelectionDirectly(item, switchId)
  } else {
    showSelectionStatus('请在 AI 网页中检查发送状态。', true)
  }
}

async function initializeSelection() {
  const browserWindow = await chrome.windows.getCurrent()
  selectionWindowId = browserWindow.id
  const key = 'selection:' + browserWindow.id
  let changed = false
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !changes[key]) return
    changed = true
    showSelection(changes[key].newValue)
  })
  const stored = await chrome.storage.session.get(key)
  if (!changed && stored[key]) showSelection(stored[key])
}

function selectionPrompt(item) {
  return '请用通俗的话解释这段文字。\n\n以下是引用的原文，仅作参考。\n' + item.text
}

function forgetSelection(item) {
  return chrome.runtime.sendMessage({ type: 'forget-selection', windowId: selectionWindowId, id: item.id })
}

async function sendSelectionDirectly(item, initialSwitchId) {
  try {
    const claimed = await chrome.runtime.sendMessage({
      type: 'claim-selection-send', windowId: selectionWindowId, id: item.id
    })
    if (!claimed || selection !== item) return
    await sitesInitialized
    if (initialSwitchId && initialSwitchId !== switchId) throw new Error('发送前切换了平台，原文已保留。')
    const target = currentSite
    const targetSwitchId = switchId
    if (!Object.hasOwn(selectionSenders, new URL(target.url).hostname)) {
      throw new Error(target.name + ' 请在原网站粘贴发送。')
    }

    showSelectionStatus('正在向 ' + target.name + ' 发送…')
    const deadline = Date.now() + 8000
    while (selection === item && switchId === targetSwitchId && !readyFrames.has(siteFrames.get(target.id)) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (selection !== item) return
    if (switchId !== targetSwitchId) throw new Error('发送前切换了平台，原文已保留。')
    const readyFrame = siteFrames.get(target.id)
    if (!readyFrames.has(readyFrame)) throw new Error(target.name + ' 尚未就绪，原文已保留。')
    await requestAi(readyFrame, 'mei-ai-send-selection', { text: selectionPrompt(item) })
    if (selection !== item) return
    showSelectionStatus('已在 ' + target.name + ' 提交。')
    await forgetSelection(item)
  } catch (error) {
    if (selection === item) showSelectionStatus(error.message, true)
  }
}

copySelection.addEventListener('click', async () => {
  if (!selection) return
  const item = selection
  try {
    await navigator.clipboard.writeText(selectionPrompt(item))
    if (selection === item) showSelectionStatus('已复制，可粘贴到 AI 输入框。', true)
  } catch {
    if (selection === item) showSelectionStatus('复制失败，请重新选中文字。', true)
  }
})
removeSelection.addEventListener('click', async () => {
  if (!selection) return
  const item = selection
  const cleared = await forgetSelection(item).catch(() => false)
  if (!cleared && selection === item) showSelectionStatus('未能关闭，请重试。', true)
})

initializeSelection().catch(console.error)


setupRegionCapture({
  ready: sitesInitialized,
  currentSite: () => currentSite,
  supportsSend: site => site?.id === 'doubao',
  prepare: (site, bytes) => requestAi(siteFrames.get(site.id), 'mei-ai-prepare-screenshot', { bytes }),
  commit: (site, token) => requestAi(siteFrames.get(site.id), 'mei-ai-commit-screenshot', { token })
}).catch(console.error)
