import { hostPattern, prepareFrames, providers } from './src/providers.js'
import { createCustomProvider, defaultProviderIds, loadProviderSettings, saveProviderSettings } from './src/provider-store.js'
import { icon, iconButton } from './src/ui-icons.js'
import { providerLogo } from './src/provider-logos.js'
import { setupWorkspaceTools } from './src/workspace-tools.js'
import { resolveQuestion } from './src/workspace-store.js'
import { closeOnBackdrop } from './src/dialog.js'
import { setupPlatformMentions } from './src/platform-mentions.js'
import { reviewQuestion } from './src/answer-reader.js'

const container = document.getElementById('providers')
const form = document.getElementById('question-form')
const input = document.getElementById('question')
const sendButton = document.getElementById('send')
const chooseButton = document.getElementById('choose-platforms')
const attachButton = document.getElementById('attach-files')
const fileInput = document.getElementById('file-input')
const attachmentList = document.getElementById('attachment-list')
const composerStatus = document.getElementById('composer-status')
const dialog = document.getElementById('platform-dialog')
closeOnBackdrop(dialog)
const reviewDialog = document.getElementById('review-dialog')
closeOnBackdrop(reviewDialog)
const reviewForm = document.getElementById('review-form')
const reviewPlatforms = document.getElementById('review-platforms')
const sendReviewButton = document.getElementById('send-review')
const options = document.getElementById('platform-options')
const platformMessage = document.getElementById('platform-message')
const addForm = document.getElementById('add-platform')
const frames = new Map()
const pending = new Map()
let customProviders = []
let selectedIds = new Set(defaultProviderIds)
let grantedDomains = new Set()
let saveQueue = Promise.resolve()
let syncQueue = Promise.resolve()
let attachments = []
let cancelBatch = false
let retryKey = ''
let submitting = false
let reviewSource = null
const previewUrls = new Map()

const allProviders = () => [...providers, ...customProviders]
const selectedProviders = () => tools.order(allProviders().filter(provider => selectedIds.has(provider.id)))
function resizeQuestion() {
  input.style.height = 'auto'
  input.style.height = Math.max(46, Math.min(130, input.scrollHeight)) + 'px'
}
input.addEventListener('input', resizeQuestion)

const tools = setupWorkspaceTools({
  container, input, frames, request: requestFrame, status: setComposerStatus,
  providers: allProviders, active: selectedProviders,
  submit: () => form.requestSubmit(),
  cancelSubmission: () => { cancelBatch = true },
  clearAttachments: () => { attachments = []; renderAttachments() },
  select: async ids => { selectedIds = new Set(ids); await saveSettings(); await syncProviders(); renderOptions() },
  navigate: (entry, url, question) => { if (!entry.frame.hasAttribute('src')) return; watchFrame(entry); entry.conversationUrl = url; entry.lastSentKey = ''; entry.lastAttachmentKey = ''; entry.originalQuestion = entry.lastQuestion = question || ''; entry.frame.src = url; setStatus(entry, '正在加载网页…') },
  newChats: () => {
    for (const entry of frames.values()) {
      if (!entry.frame.hasAttribute('src')) continue
      watchFrame(entry)
      entry.lastSentKey = ''
      entry.lastAttachmentKey = ''
      entry.originalQuestion = entry.lastQuestion = ''
      entry.conversationUrl = entry.provider.url
      entry.frame.src = entry.provider.url
      setStatus(entry, '正在打开新对话…')
    }
    input.value = ''
    retryKey = ''
    attachments = []
    renderAttachments()
    tools.saveDraft()
    resizeQuestion()
  }
})

const mentions = setupPlatformMentions(input, selectedProviders)

iconButton(sendButton, 'send', '发送问题')
iconButton(attachButton, 'paperclip', '添加附件')
iconButton(document.getElementById('close-platforms'), 'close', '关闭')
iconButton(document.getElementById('add-platform-button'), 'plus', '添加平台')
iconButton(document.getElementById('close-review'), 'close', '关闭')
document.getElementById('close-review').addEventListener('click', () => reviewDialog.close())
document.getElementById('cancel-review').addEventListener('click', () => reviewDialog.close())
reviewDialog.addEventListener('close', () => { reviewSource = null })
reviewForm.addEventListener('change', () => {
  sendReviewButton.disabled = !reviewPlatforms.querySelector('input:checked')
})
reviewForm.addEventListener('submit', async event => {
  event.preventDefault()
  const source = reviewSource
  const ids = [...reviewPlatforms.querySelectorAll('input:checked')].map(checkbox => checkbox.value)
  if (!source || !ids.length || submitting) return
  reviewDialog.close()
  await forwardForReview(source, ids)
})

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

function setComposerStatus(message) {
  composerStatus.textContent = message
  composerStatus.hidden = !message
}

function renderAttachments() {
  for (const [file, url] of previewUrls) if (!attachments.includes(file)) { URL.revokeObjectURL(url); previewUrls.delete(file) }
  attachmentList.replaceChildren()
  attachmentList.hidden = !attachments.length
  for (const file of attachments) {
    const chip = document.createElement('div')
    chip.className = 'attachment-chip'
    if (file.type.startsWith('image/')) {
      if (!previewUrls.has(file)) previewUrls.set(file, URL.createObjectURL(file))
      const image = document.createElement('img')
      image.src = previewUrls.get(file)
      image.alt = file.name
      chip.append(image)
    }
    const name = document.createElement('span')
    name.textContent = file.name
    name.title = file.name
    const remove = document.createElement('button')
    remove.type = 'button'
    iconButton(remove, 'close', '移除 ' + file.name)
    remove.addEventListener('click', () => {
      attachments = attachments.filter(item => item !== file)
      renderAttachments()
    })
    chip.append(name, remove)
    attachmentList.append(chip)
  }
}

function watchFrame(entry) {
  entry.ready = false
  clearTimeout(entry.loadTimeout)
  entry.loadTimeout = setTimeout(() => {
    if (frames.get(entry.provider.id) === entry && !entry.ready) {
      setStatus(entry, '请在网页中登录。若页面空白，请打开原站后重试。', 'error')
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
    label.append(checkbox, providerLogo(provider), name)
    row.append(label)
    const mode = document.createElement('small')
    mode.textContent = provider.id.startsWith('custom-') ? '兼容性视网站而定' : '自动'
    row.append(mode)
    if (provider.id.startsWith('custom-')) {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'secondary'
      iconButton(remove, 'trash', '删除 ' + provider.name)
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
  if (event.data?.type === 'mei-ai-unready') {
    watchFrame(entry)
    return
  }
  if (event.data?.type === 'mei-ai-ready') {
    entry.ready = true
    clearTimeout(entry.loadTimeout)
    tools.frameReady()
    setStatus(entry, '页面已就绪')
    return
  }
  if (typeof event.data?.type !== 'string' || !event.data.type.endsWith('-result')) return
  const request = pending.get(event.data.requestId)
  if (!request || request.entry !== entry || request.resultType !== event.data.type) return
  clearTimeout(request.timeout)
  pending.delete(event.data.requestId)
  if (event.data.success) request.resolve(event.data)
  else request.reject(new Error(event.data.error || '网页未能提交问题'))
})

function requestFrame(entry, type, payload) {
  if (!entry?.ready) return Promise.reject(new Error('网页尚未就绪，请确认已登录并刷新工作台'))
  const requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error(type === 'mei-ai-send' ? '未收到网页确认，请检查该站点中的问题是否已发送' : type === 'mei-ai-latest-answer' ? '未能读取回答，请刷新平台网页后重试' : '网页未确认接收附件'))
    }, type === 'mei-ai-send' ? 25000 : 10000)
    pending.set(requestId, { entry, resolve, reject, timeout, resultType: type + '-result' })
    entry.frame.contentWindow.postMessage({ type, requestId, ...payload }, new URL(entry.provider.url).origin)
  })
}

function sendToProvider(entry, question) {
  return requestFrame(entry, 'mei-ai-send', { question })
}

function attachToProvider(entry, files) {
  return requestFrame(entry, 'mei-ai-attach-files', { files })
}

function createCard(provider) {
  const section = document.createElement('section')
  section.className = 'provider'
  section.dataset.provider = provider.id
  const header = document.createElement('header')
  const title = document.createElement('h2')
  title.append(providerLogo(provider), provider.name)
  const actions = document.createElement('div')
  const link = document.createElement('a')
  link.href = provider.url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.className = 'icon-control'
  iconButton(link, 'external', '在原站打开 ' + provider.name)
  const status = document.createElement('p')
  status.className = 'status'
  status.setAttribute('role', 'status')
  const frame = document.createElement('iframe')
  frame.title = provider.name + ' 网页版'
  const entry = { provider, section, frame, status, ready: false, lastSentKey: '', authorizeButton: null }

  const review = document.createElement('button')
  review.type = 'button'
  review.className = 'secondary icon-control review-answer'
  iconButton(review, 'quote', '选择平台复核 ' + provider.name + ' 的最新回答')
  review.addEventListener('click', () => chooseReviewTargets(entry))
  entry.reviewButton = review
  actions.append(review)

  const copy = document.createElement('button')
  copy.type = 'button'
  copy.className = 'secondary'
  iconButton(copy, 'copy', '复制问题')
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
      const wasLoaded = frame.hasAttribute('src')
      const granted = await chrome.permissions.request({ origins: [hostPattern(provider.url)] })
      if (!granted) {
        setStatus(entry, '未获得站点权限，无法自动发送', 'error')
        return
      }
      await syncProviders()
      if (wasLoaded) {
        watchFrame(entry)
        entry.lastSentKey = ''
        entry.lastAttachmentKey = ''
        entry.originalQuestion = entry.lastQuestion = ''
        frame.src = provider.url
        setStatus(entry, '正在加载网页…')
      }
    } catch (error) {
      setStatus(entry, error.message || '平台授权失败', 'error')
    }
  })
  entry.authorizeButton = authorize
  actions.append(copy, authorize)
  actions.append(link)
  tools.decorate(entry, actions)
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
    }
    if (entry.authorizeButton) {
      const granted = grantedDomains.has(new URL(provider.url).hostname)
      iconButton(entry.authorizeButton, granted ? 'refresh' : 'shield', granted ? '刷新网页' : '授权自动发送')
      if (!granted) {
        entry.ready = false
        clearTimeout(entry.loadTimeout)
        entry.frame.hidden = true
        entry.frame.removeAttribute('src')
        setStatus(entry, '请点击卡片的授权按钮加载网页')
      } else if (!entry.frame.hasAttribute('src')) {
        watchFrame(entry)
        entry.frame.hidden = false
        entry.frame.src = provider.url
        setStatus(entry, '正在加载网页…')
      }
    }
    entry.section.style.order = String(active.indexOf(provider))
    if (entry.section.parentElement !== container) container.append(entry.section)
  }
  if (!active.length) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = '还没有选择平台，点击顶部“选择平台”开始。'
    container.replaceChildren(empty)
  } else {
    container.querySelector('.empty')?.remove()
  }
  const count = document.createElement('span')
  count.className = 'platform-count'
  count.textContent = active.length
  chooseButton.replaceChildren(icon('grid'), count)
  chooseButton.setAttribute('aria-label', '选择平台，当前 ' + active.length + ' 个')
  chooseButton.title = '选择平台，当前 ' + active.length + ' 个'
  sendButton.disabled = submitting || !active.length
  tools.refresh()
}

chooseButton.addEventListener('click', () => dialog.showModal())
attachButton.addEventListener('click', () => fileInput.click())
function addAttachments(incoming) {
  const unique = incoming.filter(file => !attachments.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified))
  if ([...attachments, ...unique].reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024) {
    setComposerStatus('附件总大小不能超过 20 MB')
    return
  }
  attachments.push(...unique)
  setComposerStatus('')
  renderAttachments()
}
fileInput.addEventListener('change', () => { addAttachments([...fileInput.files]); fileInput.value = '' })
form.addEventListener('paste', event => {
  const files = [...(event.clipboardData?.files || [])]
  if (!files.length || attachButton.disabled) return
  event.preventDefault()
  addAttachments(files)
})
form.addEventListener('dragover', event => {
  if (![...(event.dataTransfer?.types || [])].includes('Files')) return
  event.preventDefault()
  if (!attachButton.disabled) form.classList.add('drag-over')
})
form.addEventListener('dragleave', event => { if (!form.contains(event.relatedTarget)) form.classList.remove('drag-over') })
form.addEventListener('drop', event => {
  event.preventDefault()
  form.classList.remove('drag-over')
  if (!attachButton.disabled) addAttachments([...(event.dataTransfer?.files || [])])
})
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
  if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!sendButton.disabled) form.requestSubmit()
})

form.addEventListener('submit', async event => {
  event.preventDefault()
  const originalQuestion = input.value.trim()
  if (!originalQuestion || sendButton.disabled) return
  let resolved
  try { resolved = resolveQuestion(originalQuestion, selectedProviders(), tools.target.value) }
  catch (error) { setComposerStatus(error.message); return }
  const { question, ids } = resolved
  const targets = [...frames.values()].filter(entry => ids.includes(entry.provider.id))
  if (!question || !targets.length) return setComposerStatus('请先选择发送目标')
  const selectedAttachments = [...attachments]
  await withSubmission(async () => {
    const { submitted, skipped, failed } = await sendBatch(question, targets, selectedAttachments)
    if ((submitted || skipped) && !failed && input.value.trim() === originalQuestion) {
      input.value = ''
      attachments = []
      renderAttachments()
    } else if (failed) setComposerStatus('部分平台未发送成功，问题和附件已保留，可重试')
  })
})

function setBusy(value) {
  submitting = value
  tools.setBusy(value)
  sendButton.disabled = value || !frames.size
  chooseButton.disabled = attachButton.disabled = value
  for (const entry of frames.values()) entry.reviewButton.disabled = value
  if (value) mentions.close()
}

async function withSubmission(action) {
  if (submitting) return
  setComposerStatus('')
  cancelBatch = false
  setBusy(true)
  try {
    await action()
  } catch (error) {
    setComposerStatus(error.message || '提交失败，请重试')
  } finally {
    setBusy(false)
    tools.saveDraft()
    resizeQuestion()
  }
}

function chooseReviewTargets(source) {
  if (submitting) return
  const candidates = selectedProviders().filter(provider => provider.id !== source.provider.id)
  if (!candidates.length) return setComposerStatus('请至少再打开一个平台接收复核')
  reviewSource = source
  document.getElementById('review-source').textContent = '将 ' + source.provider.name + ' 的最新回答发送给以下选中平台，可多选。'
  reviewPlatforms.replaceChildren()
  for (const provider of candidates) {
    const row = document.createElement('div')
    row.className = 'platform-option'
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.value = provider.id
    const name = document.createElement('span')
    name.textContent = provider.name
    label.append(checkbox, providerLogo(provider), name)
    row.append(label)
    reviewPlatforms.append(row)
  }
  sendReviewButton.disabled = true
  reviewDialog.showModal()
}

async function forwardForReview(source, ids) {
  if (submitting || frames.get(source.provider.id) !== source) return
  const targets = [...frames.values()].filter(entry => entry !== source && ids.includes(entry.provider.id))
  if (!targets.length) return setComposerStatus('选中的复核平台已关闭，请重新选择')
  await withSubmission(async () => {
    setStatus(source, '正在读取最新回答…')
    try {
      const answer = await requestFrame(source, 'mei-ai-latest-answer', {})
      if (cancelBatch) throw new Error('本次复核已取消')
      if (answer.generating) throw new Error('该平台仍在生成回答，请等待结束后再复核')
      if (!answer.text?.trim()) throw new Error('未读取到回答，请确认该平台已有回答；网页改版可能需要适配')
      if (answer.tooLong) throw new Error('回答超过 50000 字，请缩短后再复核')
      const sameQuestion = !answer.question || answer.question.replace(/\s+/g, ' ').trim() === source.lastQuestion?.replace(/\s+/g, ' ').trim()
      const question = (sameQuestion ? source.originalQuestion : answer.question) || answer.question
      if (!question) throw new Error('未找到回答对应的问题，请先从顶部向该平台发送问题')
      const prompt = reviewQuestion(question, source.provider.name, answer.text)
      const { submitted, skipped, failed } = await sendBatch(prompt, targets, [], question)
      setStatus(source, failed ? '部分平台复核请求未发送成功，可再次点击复核重试' : `已将最新回答交给 ${submitted + skipped} 个平台复核`, failed ? 'error' : 'success')
      if (failed) setComposerStatus('部分复核请求未发送成功；再次点击同一回答的复核可重试')
    } catch (error) {
      setStatus(source, error.message || '复核失败', 'error')
    }
  })
}

async function sendBatch(question, targets, selectedAttachments, originalQuestion = question) {
  const files = await Promise.all(selectedAttachments.map(async file => ({
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    bytes: await file.arrayBuffer()
  }))).catch(() => { throw new Error('读取附件失败，请重新选择') })
  const sendKey = JSON.stringify([question, selectedAttachments.map(file => [file.name, file.size, file.lastModified])])
  let submitted = 0
  let skipped = 0
  let failed = 0
  const taskKey = JSON.stringify([sendKey, targets.map(entry => entry.provider.id).sort()])
  if (retryKey !== taskKey) {
    for (const entry of targets) { entry.lastSentKey = ''; entry.lastAttachmentKey = '' }
    await tools.record(question, targets, selectedAttachments)
  }
  await Promise.allSettled(targets.map(async entry => {
    if (entry.lastSentKey === sendKey) {
      setStatus(entry, '此问题已发送，已跳过重复提交', 'success')
      skipped++
      return
    }
    setStatus(entry, '正在提交…')
    try {
      if (cancelBatch) throw new Error('本轮提交已取消')
      if (files.length && entry.lastAttachmentKey !== sendKey) {
        await attachToProvider(entry, files)
        entry.lastAttachmentKey = sendKey
        await new Promise(resolve => setTimeout(resolve, 800))
      }
      if (cancelBatch) throw new Error('本轮提交已取消；附件可能已加入网页')
      await sendToProvider(entry, question)
      submitted++
      entry.lastSentKey = sendKey
      entry.lastQuestion = question
      entry.originalQuestion = originalQuestion
      setStatus(entry, files.length ? '已交给网页附件和问题，请在下方确认上传及回答' : '已触发发送，请在下方确认回答', 'success')
    } catch (error) {
      failed++
      setStatus(entry, error.message || '提交失败', 'error')
    }
  }))
  retryKey = failed ? taskKey : ''
  if (!failed) for (const entry of targets) { entry.lastSentKey = ''; entry.lastAttachmentKey = '' }
  return { submitted, skipped, failed }
}

async function initialize() {
  try {
    const settings = await loadProviderSettings()
    customProviders = settings.customProviders
    selectedIds = settings.selectedProviderIds
  } catch (error) {
    setPlatformMessage(error.message || '读取平台设置失败，已使用默认平台')
  }
  await tools.initialize()
  resizeQuestion()
  renderOptions()
  await syncProviders()
}

initialize().catch(error => setPlatformMessage(error.message || '工作台初始化失败'))
