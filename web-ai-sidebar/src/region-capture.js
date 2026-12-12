import { iconButton } from './ui-icons.js'
import { regionViewport, selectRegion } from './region-overlay.js'

export async function setupRegionCapture(api) {
  const get = id => document.getElementById('screenshot-' + id)
  const dialog = get('dialog'), image = get('image'), hint = get('hint'), progress = get('progress')
  const close = get('close'), reselect = get('reselect'), copy = get('copy'), send = get('send'), status = get('status')
  iconButton(close, 'close', '关闭截图')

  const { id: windowId } = await chrome.windows.getCurrent()
  const key = 'screenshot:' + windowId
  let request, target, blob, previewUrl
  let busy = false
  let locked = false

  async function assertSource(item) {
    const [active] = await chrome.tabs.query({ active: true, windowId })
    if (!active || active.id !== item.tabId || active.url !== item.url) {
      throw new Error('已离开原网页，请回到原网页重选。')
    }
  }

  async function watchSource(item, action, cancel) {
    let changed = false
    const invalidate = () => {
      changed = true
      cancel?.()
    }
    const activated = info => { if (info.windowId === windowId && info.tabId !== item.tabId) invalidate() }
    const updated = (id, info) => { if (id === item.tabId && (info.url || info.status === 'loading')) invalidate() }
    chrome.tabs.onActivated.addListener(activated)
    chrome.tabs.onUpdated.addListener(updated)
    try {
      const verify = async () => {
        await assertSource(item)
        if (changed) throw new Error('网页已切换，请回到原网页重选。')
      }
      await verify()
      return await action(verify)
    } finally {
      chrome.tabs.onActivated.removeListener(activated)
      chrome.tabs.onUpdated.removeListener(updated)
    }
  }

  function clearPreview() {
    blob = null
    image.hidden = true
    image.removeAttribute('src')
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    previewUrl = null
  }

  function closePreview() {
    dialog.close()
    request = null
    clearPreview()
    status.textContent = ''
  }

  function setControls() {
    reselect.disabled = busy
    close.disabled = busy
    copy.hidden = !blob
    copy.disabled = busy
    send.hidden = !blob || !api.supportsSend(target)
    send.disabled = busy || locked
    send.textContent = target ? '发送给' + target.name : ''
  }

  async function capture(item) {
    const script = (func, args) => chrome.scripting.executeScript({ target: { tabId: item.tabId }, func, args })
    const cancel = () => script(id => globalThis.__meiCancelRegion?.(id), [item.id]).catch(() => {})
    return watchSource(item, async verify => {
      const [injected] = await script(selectRegion, [item.id, item.url])
      if (!injected?.result || request !== item) return null
      const { rectangle, viewport } = injected.result
      if (viewport[5] !== 1 || viewport[6] || viewport[7]) throw new Error('请结束触控缩放后重新框选。')
      const verifyViewport = async () => {
        await verify()
        const [current] = await script(regionViewport)
        if (current?.result?.join() !== viewport.join()) throw new Error('网页大小或位置已变化，请重选。')
      }
      await verifyViewport()
      const data = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
      await verifyViewport()
      return cropImage(data, rectangle, viewport)
    }, cancel)
  }

  async function choose(item) {
    if (busy || request) return
    request = item
    locked = false
    clearPreview()
    setControls()
    progress.hidden = false
    try {
      await api.ready
      if (request !== item) return
      target = api.currentSite()
      const result = await capture(item)
      if (request !== item) return
      if (!result) {
        request = null
        return
      }
      blob = result
      previewUrl = URL.createObjectURL(blob)
      image.src = previewUrl
      image.hidden = false
      hint.textContent = api.supportsSend(target) ? '核对选区后即可发送' : '可复制选区，再粘贴到 ' + target.name
      status.textContent = ''
      setControls()
      dialog.showModal()
    } catch (error) {
      if (request !== item) return
      hint.textContent = '未能截取选区'
      status.textContent = /permission|cannot access|activeTab/i.test(error.message)
        ? '无法访问当前页，请在原网页右键「框选截图」重试。'
        : error.message || '请在要截图的网页重新框选。'
      setControls()
      if (!dialog.open) dialog.showModal()
    } finally {
      progress.hidden = true
    }
  }

  copy.addEventListener('click', async () => {
    if (!blob || busy) return
    const current = blob
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': current })])
      if (blob === current) status.textContent = '已复制截图。'
    } catch { if (blob === current) status.textContent = '复制失败，请重试。' }
  })

  send.addEventListener('click', async () => {
    if (!blob || send.hidden || send.disabled) return
    busy = true
    setControls()
    status.textContent = '正在上传选区…'
    try {
      await watchSource(request, async verify => {
        const site = target
        const bytes = await blob.arrayBuffer()
        await verify()
        if (api.currentSite() !== site) throw new Error('平台已切换，请重选。')
        locked = true
        const { token } = await api.prepare(site, bytes)
        await verify()
        if (api.currentSite() !== site) throw new Error('平台已切换，请检查豆包附件。')
        status.textContent = '正在提交给' + site.name + '…'
        await api.commit(site, token)
      })
      closePreview()
    } catch (error) {
      status.textContent = error.message
    } finally {
      busy = false
      setControls()
    }
  })

  reselect.addEventListener('click', () => {
    const item = request
    closePreview()
    if (item) void choose({ ...item, id: crypto.randomUUID() })
  })
  close.addEventListener('click', closePreview)
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (!busy) closePreview()
  })

  async function consume(item) {
    const claimed = await chrome.runtime.sendMessage({ type: 'take-screenshot', windowId, id: item.id }).catch(() => false)
    if (!claimed || busy) return
    if (dialog.open) closePreview()
    await choose(item)
  }

  let changed = false
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !changes[key]) return
    changed = true
    if (changes[key].newValue) void consume(changes[key].newValue)
  })
  const stored = await chrome.storage.session.get(key)
  if (!changed && stored[key]) void consume(stored[key])
}

async function cropImage(data, rectangle, viewport) {
  const image = new Image()
  image.src = data
  await image.decode()
  const scaleX = image.naturalWidth / viewport[0]
  const scaleY = image.naturalHeight / viewport[1]
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || Math.abs(scaleX - scaleY) > 0.02) {
    throw new Error('网页画面大小已变化，请重选。')
  }
  const x = Math.floor(rectangle.x * scaleX)
  const y = Math.floor(rectangle.y * scaleY)
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(image.naturalWidth, Math.ceil((rectangle.x + rectangle.w) * scaleX)) - x
  canvas.height = Math.min(image.naturalHeight, Math.ceil((rectangle.y + rectangle.h) * scaleY)) - y
  canvas.getContext('2d').drawImage(image, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob)
    else reject(new Error('无法生成截图，请重选。'))
  }, 'image/png'))
}
