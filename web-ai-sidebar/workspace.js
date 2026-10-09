import { prepareFrame, providers } from './src/providers.js'

const container = document.getElementById('providers')
const form = document.getElementById('question-form')
const input = document.getElementById('question')
const sendButton = document.getElementById('send')
const frames = new Map()
const pending = new Map()

function setStatus(entry, message, state = '') {
  entry.status.textContent = message
  entry.status.dataset.state = state
}

window.addEventListener('message', event => {
  const entry = [...frames.values()].find(item =>
    event.source === item.frame.contentWindow && event.origin === new URL(item.provider.url).origin
  )
  if (!entry) return
  if (event.data?.type === 'mei-ai-ready') {
    entry.ready = true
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

for (const provider of providers) {
  const section = document.createElement('section')
  section.className = 'provider'
  const header = document.createElement('header')
  const title = document.createElement('h2')
  title.textContent = provider.name
  const link = document.createElement('a')
  link.href = provider.url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = '原站打开'
  header.append(title, link)
  const status = document.createElement('p')
  status.className = 'status'
  status.setAttribute('role', 'status')
  const frame = document.createElement('iframe')
  frame.title = `${provider.name} 网页版`
  const entry = { provider, frame, status, ready: false, lastSentQuestion: '' }
  frames.set(provider.id, entry)
  section.append(header, status, frame)
  container.append(section)
  setStatus(entry, '正在加载网页…')
  prepareFrame(provider).then(() => { frame.src = provider.url }).catch(() => {
    setStatus(entry, '嵌入准备失败，请检查扩展权限', 'error')
  })
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  const question = input.value.trim()
  if (!question || sendButton.disabled) return
  sendButton.disabled = true
  await Promise.allSettled([...frames.values()].map(async entry => {
    if (entry.lastSentQuestion === question) {
      setStatus(entry, '此问题已发送，已跳过重复提交', 'success')
      return
    }
    setStatus(entry, '正在提交…')
    try {
      await sendToProvider(entry, question)
      entry.lastSentQuestion = question
      setStatus(entry, '已触发发送，请在下方确认回答', 'success')
    } catch (error) {
      setStatus(entry, error.message || '提交失败', 'error')
    }
  }))
  sendButton.disabled = false
})
