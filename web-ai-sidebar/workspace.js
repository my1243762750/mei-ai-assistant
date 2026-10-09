import { hostPattern, prepareFrames, providers } from './src/providers.js'
import { createCustomProvider, loadProviderSettings, saveProviderSettings } from './src/provider-store.js'

const container = document.getElementById('providers')
const form = document.getElementById('question-form')
const input = document.getElementById('question')
const sendButton = document.getElementById('send')
const chooseButton = document.getElementById('choose-platforms')
const dialog = document.getElementById('platform-dialog')
const options = document.getElementById('platform-options')
const platformMessage = document.getElementById('platform-message')
const addForm = document.getElementById('add-platform')
const frames = new Map()
const pending = new Map()
let customProviders = []
let selectedIds = new Set(['doubao', 'deepseek'])
let grantedDomains = new Set()
let saveQueue = Promise.resolve()
let syncQueue = Promise.resolve()

const allProviders = () => [...providers, ...customProviders]
const selectedProviders = () => allProviders().filter(provider => selectedIds.has(provider.id))

function saveSettings() {
  const custom = [...customProviders]
  const selected = new Set(selectedIds)
  saveQueue = saveQueue.catch(() => {}).then(() => saveProviderSettings(custom, selected))
  return saveQueue
}

function setStatus(entry, message, state = '') {
  entry.status.textContent = message
  entry.status.dataset.state = state
}

function watchFrame(entry) {
  entry.ready = false
  clearTimeout(entry.loadTimeout)
  entry.loadTimeout = setTimeout(() => {
    if (frames.get(entry.provider.id) === entry && !entry.ready) {
      const message = entry.provider.id === 'gemini'
        ? 'Gemini 未能嵌入；请先在原站登录后刷新，仍失败可能是登录或嵌入限制'
        : entry.provider.id === 'cursor'
          ? 'Cursor 未就绪；请先在原站登录并完成设置后刷新工作台'
          : '网页未就绪；可能受到登录或嵌入限制'
      setStatus(entry, message, 'error')
    }
  }, 15000)
}

function setPlatformMessage(message, state = 'error') {
  platformMessage.textContent = message
  platformMessage.dataset.state = message ? state : ''
}

function renderOptions() {
  options.replaceChildren()
  for (const provider of allProviders()) {
    const row = document.createElement('div')
    row.className = 'platform-option'
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = selectedIds.has(provider.id)
    checkbox.addEventListener('change', async () => {
      setPlatformMessage('')
      if (checkbox.checked) {
        selectedIds.add(provider.id)
        try {
          const granted = await chrome.permissions.request({ origins: [hostPattern(provider.url)] })
          if (!granted) setPlatformMessage('请在平台卡片中授权，才能自动发送')
        } catch (error) {
          setPlatformMessage(error.message || '站点授权失败')
        }
      }
      else selectedIds.delete(provider.id)
      try {
        await saveSettings()
        await syncProviders()
      } catch (error) {
        setPlatformMessage(error.message || '保存平台选择失败')
      }
    })
    const name = document.createElement('span')
    name.textContent = provider.name
    label.append(checkbox, name)
    row.append(label)
    const mode = document.createElement('small')
    mode.textContent = provider.mode === 'auto' ? '自动' : '手动'
    row.append(mode)
    if (provider.id.startsWith('custom-')) {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'secondary'
      remove.textContent = '删除'
      remove.setAttribute('aria-label', '删除 ' + provider.name)
      remove.addEventListener('click', async () => {
        selectedIds.delete(provider.id)
        customProviders = customProviders.filter(item => item.id !== provider.id)
        setPlatformMessage('')
        try {
          await saveSettings()
          await syncProviders()
          renderOptions()
        } catch (error) {
          setPlatformMessage(error.message || '删除平台失败')
        }
      })
      row.append(remove)
    }
    options.append(row)
  }
}

window.addEventListener('message', event => {
  const entry = [...frames.values()].find(item =>
    event.source === item.frame.contentWindow && event.origin === new URL(item.provider.url).origin
  )
  if (!entry) return
  if (event.data?.type === 'mei-ai-ready') {
    entry.ready = true
    clearTimeout(entry.loadTimeout)
    setStatus(entry, '页面已就绪')
    return
  }
  if (event.data?.type !== 'mei-ai-send-result') return
  const request = pending.get(event.data.requestId)
  if (!request || request.entry !== entry) return
  clearTimeout(request.timeout)
  pending.delete(event.data.requestId)
  if (event.data.success) request.resolve()
  else request.reject(new Error(event.data.error || '网页未能提交问题'))
})

function sendToProvider(entry, question) {
  if (!entry.ready) return Promise.reject(new Error('网页尚未就绪，请确认已登录并刷新工作台'))
  const requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('未收到网页确认，请检查该站点中的问题是否已发送'))
    }, 10000)
    pending.set(requestId, { entry, resolve, reject, timeout })
    entry.frame.contentWindow.postMessage({ type: 'mei-ai-send', requestId, question }, new URL(entry.provider.url).origin)
  })
}

function createCard(provider) {
  const section = document.createElement('section')
  section.className = 'provider'
  section.dataset.provider = provider.id
  const header = document.createElement('header')
  const title = document.createElement('h2')
  title.textContent = provider.name
  const actions = document.createElement('div')
  if (provider.id === 'qianwen') {
    const width = document.createElement('input')
    width.type = 'range'
    width.min = '680'
    width.max = '1400'
    width.step = '40'
    width.value = String(Math.max(680, Math.min(1400, Number(localStorage.getItem('qianwen-width')) || 980)))
    width.setAttribute('aria-label', '调整千问卡片宽度')
    section.style.setProperty('--qianwen-width', width.value + 'px')
    width.addEventListener('input', () => section.style.setProperty('--qianwen-width', width.value + 'px'))
    width.addEventListener('change', () => localStorage.setItem('qianwen-width', width.value))
    actions.append(width)
  }
  const link = document.createElement('a')
  link.href = provider.url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = '原站打开'
  const status = document.createElement('p')
  status.className = 'status'
  status.setAttribute('role', 'status')
  const frame = document.createElement('iframe')
  frame.title = provider.name + ' 网页版'
  const entry = { provider, section, frame, status, ready: false, lastSentQuestion: '', authorizeButton: null }

  const copy = document.createElement('button')
  copy.type = 'button'
  copy.className = 'secondary'
  copy.textContent = '复制问题'
  copy.addEventListener('click', async () => {
    const question = input.value.trim()
    if (!question) {
      input.focus()
      setStatus(entry, '请先在顶部输入问题', 'error')
      return
    }
    try {
      await navigator.clipboard.writeText(question)
      setStatus(entry, '问题已复制；请在网页中粘贴并发送', 'success')
    } catch {
      setStatus(entry, '复制失败，请手动复制顶部的问题', 'error')
    }
  })
  const authorize = document.createElement('button')
  authorize.type = 'button'
  authorize.className = 'secondary'
  authorize.addEventListener('click', async () => {
    try {
      const granted = await chrome.permissions.request({ origins: [hostPattern(provider.url)] })
      if (!granted) {
        setStatus(entry, '未获得站点权限，无法自动发送', 'error')
        return
      }
      await syncProviders()
      watchFrame(entry)
      frame.src = provider.url
      setStatus(entry, '正在加载网页…')
    } catch (error) {
      setStatus(entry, error.message || '平台授权失败', 'error')
    }
  })
  entry.authorizeButton = authorize
  actions.append(copy, authorize)
  actions.append(link)
  header.append(title, actions)
  section.append(header, status, frame)
  return entry
}

function syncProviders() {
  syncQueue = syncQueue.catch(() => {}).then(renderSelectedProviders)
  return syncQueue
}

async function renderSelectedProviders() {
  const active = selectedProviders()
  let domains = new Set()
  try {
    domains = await prepareFrames(active)
  } catch (error) {
    setPlatformMessage(error.message || '站点嵌入准备失败')
  }
  grantedDomains = domains

  const activeIds = new Set(active.map(provider => provider.id))
  for (const [id, entry] of frames) {
    if (!activeIds.has(id)) {
      clearTimeout(entry.loadTimeout)
      entry.section.remove()
      frames.delete(id)
    }
  }
  for (const provider of active) {
    let entry = frames.get(provider.id)
    if (!entry) {
      entry = createCard(provider)
      frames.set(provider.id, entry)
      setStatus(entry, domains.has(new URL(provider.url).hostname) ? '正在加载网页…' : '请授权站点后自动发送')
      if (domains.has(new URL(provider.url).hostname)) watchFrame(entry)
      entry.frame.src = provider.url
    }
    if (entry.authorizeButton) {
      const granted = grantedDomains.has(new URL(provider.url).hostname)
      entry.authorizeButton.textContent = granted ? '刷新网页' : '授权自动发送'
      if (!granted) {
        entry.ready = false
        setStatus(entry, '请授权站点后自动发送')
      }
    }
    container.append(entry.section)
  }
  if (!active.length) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = '还没有选择平台，点击顶部“选择平台”开始。'
    container.replaceChildren(empty)
  } else {
    container.querySelector('.empty')?.remove()
  }
  chooseButton.textContent = '选择平台 (' + active.length + ')'
  sendButton.disabled = !active.length
}

chooseButton.addEventListener('click', () => dialog.showModal())
document.getElementById('close-platforms').addEventListener('click', () => dialog.close())
addForm.addEventListener('submit', async event => {
  event.preventDefault()
  try {
    const provider = createCustomProvider(
      document.getElementById('platform-name').value,
      document.getElementById('platform-url').value,
      allProviders()
    )
    customProviders.push(provider)
    selectedIds.add(provider.id)
    const granted = await chrome.permissions.request({ origins: [hostPattern(provider.url)] }).catch(() => false)
    await saveSettings()
    await syncProviders()
    renderOptions()
    addForm.reset()
    setPlatformMessage(granted ? '已添加，可在顶部一键发送' : '已添加；请在平台卡片中授权后自动发送', granted ? 'success' : 'error')
  } catch (error) {
    setPlatformMessage(error.message || '添加平台失败')
  }
})

input.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!sendButton.disabled) form.requestSubmit()
})

form.addEventListener('submit', async event => {
  event.preventDefault()
  const question = input.value.trim()
  if (!question || sendButton.disabled) return
  sendButton.disabled = true
  chooseButton.disabled = true
  let submitted = false
  await Promise.allSettled([...frames.values()].map(async entry => {
    if (entry.lastSentQuestion === question) {
      setStatus(entry, '此问题已发送，已跳过重复提交', 'success')
      return
    }
    setStatus(entry, '正在提交…')
    try {
      await sendToProvider(entry, question)
      submitted = true
      entry.lastSentQuestion = question
      setStatus(entry, '已触发发送，请在下方确认回答', 'success')
    } catch (error) {
      setStatus(entry, error.message || '提交失败', 'error')
    }
  }))
  if (submitted && input.value.trim() === question) input.value = ''
  sendButton.disabled = false
  chooseButton.disabled = false
})

async function initialize() {
  try {
    const settings = await loadProviderSettings()
    customProviders = settings.customProviders
    selectedIds = settings.selectedProviderIds
  } catch (error) {
    setPlatformMessage(error.message || '读取平台设置失败，已使用默认平台')
  }
  renderOptions()
  await syncProviders()
}

initialize().catch(error => setPlatformMessage(error.message || '工作台初始化失败'))
