import { prepareFrame, providers, hostPattern } from './src/providers.js'
import { loadProviderSettings } from './src/provider-store.js'
import { icon, iconButton } from './src/ui-icons.js'
import { providerLogo } from './src/provider-logos.js'

const picker = document.getElementById('site-picker')
const menu = document.getElementById('site-menu')
const menuBackdrop = document.getElementById('site-menu-backdrop')
const list = document.getElementById('site-list')
const main = document.querySelector('main')
const errorBox = document.getElementById('error')
const openSite = document.getElementById('open-site')
const siteFrames = new Map([['doubao', document.getElementById('site-frame')]])
let allSites = providers
let currentSite = providers[0]
let switchId = 0
let prepareQueue = Promise.resolve()
iconButton(document.getElementById('workspace-link'), 'grid', '打开多 AI 工作台')
iconButton(openSite, 'external', '在新标签打开当前平台')
document.getElementById('page-icon').append(icon('quote'))
iconButton(document.getElementById('manage-platforms'), 'settings', '管理平台')

let openingWorkspace = false
for (const link of [document.getElementById('workspace-link'), document.getElementById('manage-platforms')]) {
  link.addEventListener('click', async event => {
    event.preventDefault()
    if (openingWorkspace) return
    openingWorkspace = true
    try {
      const current = await chrome.windows.getCurrent()
      const result = await chrome.runtime.sendMessage({ type: 'mei-ai-open-workspace', windowId: current.id })
      if (!result?.ok) throw new Error('打开失败')
    } catch {
      openingWorkspace = false
      showError('打开工作台失败，请重新点击入口')
    }
  })
}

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
  errorBox.replaceChildren(icon('panels'), title, detail)
  errorBox.hidden = false
}

function closeMenu() {
  menu.hidden = true
  menuBackdrop.hidden = true
  picker.setAttribute('aria-expanded', 'false')
}

async function selectSite(provider, requestPermission = false) {
  const sequence = ++switchId
  currentSite = provider
  closeMenu()
  renderPicker()
  errorBox.hidden = true
  pageToggle.checked = false
  contextStatus.hidden = true
  for (const frame of siteFrames.values()) frame.hidden = true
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
    frame.hidden = false
    await chrome.storage.local.set({ sidepanelProviderId: provider.id })
  } catch (error) {
    if (sequence === switchId) showError(error.message || '请检查站点权限')
  }
}

picker.addEventListener('click', () => {
  menu.hidden = !menu.hidden
  menuBackdrop.hidden = menu.hidden
  picker.setAttribute('aria-expanded', String(!menu.hidden))
})
menuBackdrop.addEventListener('click', closeMenu)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMenu()
})
document.addEventListener('click', event => {
  if (!menu.hidden && !menu.contains(event.target) && !picker.contains(event.target)) closeMenu()
})

async function initializeSites() {
  const [settings, stored] = await Promise.all([
    loadProviderSettings(),
    chrome.storage.local.get({ sidepanelProviderId: 'doubao' })
  ])
  allSites = [...providers, ...settings.customProviders]
  renderPicker()
  const selected = allSites.find(provider => provider.id === stored.sidepanelProviderId)
  if (selected && selected.id !== 'doubao') await selectSite(selected)
}

initializeSites().catch(() => renderPicker())

chrome.storage.onChanged.addListener(async changes => {
  if (!changes.customProviders) return
  const settings = await loadProviderSettings()
  allSites = [...providers, ...settings.customProviders]
  if (!allSites.some(provider => provider.id === currentSite.id)) await selectSite(providers[0])
  else renderPicker()
})

const pageToggle = document.getElementById('include-page')
const contextStatus = document.getElementById('context-status')

pageToggle.addEventListener('change', async () => {
  if (!pageToggle.checked) {
    contextStatus.textContent = '已取消引用；已添加的附件请在 AI 页面中删除'
    contextStatus.hidden = false
    return
  }

  contextStatus.textContent = '正在读取当前网页…'
  contextStatus.hidden = false
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) throw new Error('找不到当前标签页')
    if (!/^https?:\/\//.test(tab.url || '')) throw new Error('浏览器内置页不能引用，请打开普通网页')

    const url = new URL(tab.url)
    const granted = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] })
    if (!granted) throw new Error('未授予当前网站的读取权限')

    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection()?.toString().trim()
        const body = document.querySelector('article, main, [role="main"]') || document.body
        const text = selection || body.innerText.trim()
        return {
          title: document.title,
          url: location.href,
          text: text.slice(0, 12000),
          truncated: text.length > 12000
        }
      }
    })
    const page = result.result
    if (!page?.text) throw new Error('当前网页没有可读取的文字')
    const text = `标题：${page.title}\n网址：${page.url}\n内容：\n${page.text}${page.truncated ? '\n（内容已截取前 12000 字）' : ''}`
    await attachToAi(text)
    contextStatus.textContent = '已尝试添加网页附件；确认附件显示后输入问题并发送'
  } catch (error) {
    pageToggle.checked = false
    contextStatus.textContent = error.message || '引用失败，请重试'
  }
})

function attachToAi(text) {
  const frame = document.querySelector('iframe:not([hidden])')
  if (!frame?.hasAttribute('src')) throw new Error('请等待 AI 页面加载')

  const requestId = crypto.randomUUID()
  const origin = new URL(frame.src).origin
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onResult)
      reject(new Error('未能添加附件，请确认 AI 页面已加载'))
    }, 5000)
    function onResult(event) {
      if (event.source !== frame.contentWindow || event.origin !== origin ||
          event.data?.type !== 'mei-ai-attach-result' || event.data.requestId !== requestId) return
      clearTimeout(timeout)
      window.removeEventListener('message', onResult)
      if (event.data.success) resolve()
      else reject(new Error('此 AI 页面没有找到文件上传入口'))
    }
    window.addEventListener('message', onResult)
    frame.contentWindow.postMessage({ type: 'mei-ai-attach', requestId, text }, origin)
  })
}
