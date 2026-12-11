import { iconButton } from './ui-icons.js'

export async function setupRegionCapture(api) {
  const get = id => document.getElementById('screenshot-' + id)
  const dialog = get('dialog'), preview = get('preview'), image = get('image'), box = get('box')
  const close = get('close'), copy = get('copy'), send = get('send'), status = get('status')
  iconButton(close, 'close', '关闭截图')

  const { id: windowId } = await chrome.windows.getCurrent()
  const key = 'screenshot:' + windowId
  let request, target, rectangle, start
  let busy = false
  let locked = false

  async function assertSource(item) {
    const [active] = await chrome.tabs.query({ active: true, windowId })
    if (!active || active.id !== item.tabId || active.url !== item.url) {
      throw new Error('网页已经切换，请在要截图的网页重新框选。')
    }
  }

  async function capture(item) {
    let changed = false
    const activated = info => { if (info.windowId === windowId && info.tabId !== item.tabId) changed = true }
    const updated = (id, info) => { if (id === item.tabId && (info.url || info.status === 'loading')) changed = true }
    chrome.tabs.onActivated.addListener(activated)
    chrome.tabs.onUpdated.addListener(updated)
    try {
      await assertSource(item)
      const data = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
      await assertSource(item)
      if (changed) throw new Error('网页已经切换，请重新框选。')
      return data
    } finally {
      chrome.tabs.onActivated.removeListener(activated)
      chrome.tabs.onUpdated.removeListener(updated)
    }
  }

  function reset() {
    start = rectangle = null
    preview.hidden = box.hidden = copy.disabled = send.disabled = true
    image.removeAttribute('src')
  }

  async function choose(item) {
    const claimed = await chrome.runtime.sendMessage({ type: 'take-screenshot', windowId, id: item.id }).catch(() => false)
    if (!claimed || busy) return
    request = item
    target = api.currentSite()
    locked = false
    reset()
    send.hidden = !api.supportsSend()
    send.textContent = '发送给 ' + target.name
    status.textContent = '正在截取当前网页…'
    if (!dialog.open) dialog.showModal()
    try {
      const data = await capture(item)
      if (request !== item) return
      image.src = data
      await image.decode()
      if (request !== item) return
      preview.hidden = false
      status.textContent = send.hidden ? target.name + ' 可复制截图后手动粘贴。' : ''
    } catch {
      if (request === item) status.textContent = '截图失败，请在原网页右键「框选截图」重试。'
    }
  }

  function point(event) {
    const bounds = image.getBoundingClientRect()
    const clamp = value => Math.max(0, Math.min(1, value))
    return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) }
  }

  function draw(event) {
    const end = point(event)
    rectangle = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) }
    const { x, y, w, h } = rectangle
    Object.assign(box.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' })
    box.hidden = false
  }

  preview.addEventListener('pointerdown', event => {
    if (busy || event.button !== 0 || !event.isPrimary) return
    preview.setPointerCapture(event.pointerId)
    start = point(event)
    draw(event)
    copy.disabled = send.disabled = true
  })
  preview.addEventListener('pointermove', event => { if (start && event.isPrimary) draw(event) })
  preview.addEventListener('pointerup', event => {
    if (!start || !event.isPrimary) return
    draw(event)
    start = null
    copy.disabled = rectangle.w * image.naturalWidth < 12 || rectangle.h * image.naturalHeight < 12
    send.disabled = copy.disabled || locked
  })
  preview.addEventListener('pointercancel', () => {
    start = rectangle = null
    copy.disabled = send.disabled = box.hidden = true
  })

  function crop() {
    const canvas = document.createElement('canvas')
    const width = image.naturalWidth, height = image.naturalHeight
    const x = Math.floor(rectangle.x * width), y = Math.floor(rectangle.y * height)
    canvas.width = Math.min(width - x, Math.ceil((rectangle.x + rectangle.w) * width) - x)
    canvas.height = Math.min(height - y, Math.ceil((rectangle.y + rectangle.h) * height) - y)
    canvas.getContext('2d').drawImage(image, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('无法生成截图。'))
    }, 'image/png'))
  }

  copy.addEventListener('click', async () => {
    if (copy.disabled || busy) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': crop() })])
      status.textContent = '截图已复制，请在 AI 输入框粘贴。'
    } catch { status.textContent = '复制失败，请重试。' }
  })

  send.addEventListener('click', async () => {
    if (send.disabled || send.hidden || busy) return
    busy = true
    send.disabled = copy.disabled = close.disabled = true
    status.textContent = '正在上传选区…'
    let changed = false
    const activated = info => { if (info.windowId === windowId && info.tabId !== request.tabId) changed = true }
    const updated = (id, info) => { if (id === request.tabId && (info.url || info.status === 'loading')) changed = true }
    chrome.tabs.onActivated.addListener(activated)
    chrome.tabs.onUpdated.addListener(updated)
    try {
      await assertSource(request)
      if (api.currentSite() !== target) throw new Error('平台已经切换，请重新框选。')
      const bytes = await (await crop()).arrayBuffer()
      await assertSource(request)
      if (api.currentSite() !== target) throw new Error('平台已经切换，请重新框选。')
      locked = true
      const { token } = await api.prepare(target, bytes)
      await assertSource(request)
      if (changed || api.currentSite() !== target) {
        throw new Error('网页或平台在上传期间已切换，请检查豆包附件。')
      }
      await api.commit(target, token)
      dialog.close()
    } catch (error) {
      status.textContent = error.message
    } finally {
      chrome.tabs.onActivated.removeListener(activated)
      chrome.tabs.onUpdated.removeListener(updated)
      busy = false
      close.disabled = false
      if (dialog.open) {
        copy.disabled = false
        send.disabled = locked
      }
    }
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  dialog.addEventListener('close', () => {
    if (dialog.open) return
    request = null
    reset()
    status.textContent = ''
  })

  let changed = false
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !changes[key]) return
    changed = true
    if (changes[key].newValue) void choose(changes[key].newValue)
  })
  const stored = await chrome.storage.session.get(key)
  if (!changed && stored[key]) void choose(stored[key])
}
