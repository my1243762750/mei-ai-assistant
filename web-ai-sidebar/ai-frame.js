import { selectionEditors } from './src/providers.js'
import { comparableText, currentText, findInput, replaceDraft } from './src/send-dom.js'

function comparableDraft(text) {
  return comparableText(text).replace(/[ \t]+/g, ' ')
}

function doubaoNeedsLogin() {
  if (new URLSearchParams(location.search).get('from_logout') === '1') return true
  return [...document.querySelectorAll('button, a, [role="button"]')].some(element =>
    element.getClientRects().length && /^(登录|立即登录|登录豆包)$/.test((element.getAttribute('aria-label') || element.textContent).trim())
  )
}

const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')
if (window.top !== window && window.parent === window.top &&
    location.ancestorOrigins?.[0] === extensionOrigin && !window.__meiAiFrameInitialized) {
  window.__meiAiFrameInitialized = true
  const acceptsFile = (input, file) => !input.accept || input.accept.split(',').some(value => {
    const accept = value.trim().toLowerCase()
    return accept === '*' || accept === '*/*' || (accept.startsWith('.') ? file.name.toLowerCase().endsWith(accept)
      : accept.endsWith('/*') ? (file.type || '').startsWith(accept.slice(0, -1)) : (file.type || '').toLowerCase() === accept)
  })
  const fileInput = (files = []) => [...document.querySelectorAll('input[type="file"]')].find(element =>
    !element.disabled && (files.length <= 1 || element.multiple) && files.every(file => acceptsFile(element, file)))
  const waitForFileInput = (files = []) => new Promise(resolve => {
    let timer
    const observer = new MutationObserver(check)
    function check() {
      const input = fileInput(files)
      if (!input) return
      clearTimeout(timer)
      observer.disconnect()
      resolve(input)
    }
    observer.observe(document.body, { childList: true, subtree: true })
    timer = setTimeout(() => { observer.disconnect(); resolve(fileInput(files)) }, 2500)
    check()
  })
  const openAttachmentEntry = async (files = []) => {
    const composer = [...document.querySelectorAll('textarea, [contenteditable="true"]')].find(element => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    })
    const controls = [...document.querySelectorAll('button, [role="button"]')]
    const labeled = controls.find(element => /上传|附件|文件|upload|attach/i.test(
      `${element.getAttribute('aria-label') || ''} ${element.getAttribute('title') || ''}`
    ))
    if (labeled) labeled.click()
    else if (composer) {
      const rect = composer.getBoundingClientRect()
      const nearby = controls.filter(element => {
        const bounds = element.getBoundingClientRect()
        return bounds.width > 0 && bounds.height > 0 && Math.abs(bounds.bottom - rect.bottom) < 140 &&
          bounds.left >= rect.left - 100 && bounds.left < rect.left + 140
      })
      nearby.find(element => /^(\+|添加|add)$/i.test(element.textContent.trim()) ||
        /plus|add/i.test(`${element.className} ${element.getAttribute('data-testid') || ''}`))?.click()
    }
    let input = await waitForFileInput(files)
    if (input) return input
    const menuItem = [...document.querySelectorAll('button, [role="menuitem"], [role="option"]')].find(element =>
      /上传文件|上传图片|添加附件|upload file|attach file/i.test(element.textContent.trim())
    )
    menuItem?.click()
    input = await waitForFileInput(files)
    return input
  }

  window.addEventListener('message', async event => {
    if (event.source !== window.parent || event.origin !== extensionOrigin) return

    const { type, requestId, text, name } = event.data || {}
    if (!['mei-ai-attach', 'mei-ai-fill-selection', 'mei-ai-send-selection'].includes(type)) return
    if (typeof requestId !== 'string' || typeof text !== 'string' || !text.trim()) return
    const reply = payload => window.parent.postMessage({ type: type + '-result', requestId, ...payload }, extensionOrigin)
    try {
      if (type !== 'mei-ai-attach') {
        const direct = type === 'mei-ai-send-selection'
        if (direct && location.hostname !== 'www.doubao.com') throw new Error('当前平台请手动发送。')
        if (direct && doubaoNeedsLogin()) throw new Error('请先登录豆包。原文已保留。')
        const input = findInput(selectionEditors[location.hostname] || [])
        if (!input || input.readOnly || input.getAttribute('aria-disabled') === 'true' ||
            input.matches('[data-placeholder*="请登录"]')) {
          throw new Error('找不到可用的 AI 输入框，请确认已登录，或复制后手动粘贴。')
        }
        const expected = comparableDraft(text)
        const draft = comparableDraft(currentText(input))
        if (draft && (direct || draft !== expected)) throw new Error('AI 输入框已有草稿，请处理后重试，或复制问题。')
        if (!draft) replaceDraft(input, text)
        await new Promise(resolve => setTimeout(resolve, 180))
        if (!input.isConnected || comparableDraft(currentText(input)) !== expected) throw new Error('请检查 AI 输入框，或复制问题后粘贴。')
        if (direct) {
          const buttons = [...document.querySelectorAll('button[data-testid="chat_input_send_button"][data-chat-action="send"]')]
            .filter(button => button.getClientRects().length && !button.disabled && button.getAttribute('aria-disabled') === 'false')
          if (doubaoNeedsLogin()) throw new Error('请先登录豆包。原文已保留。')
          if (buttons.length !== 1) throw new Error('正文已填入，豆包发送按钮未就绪，请在网页中检查。')
          buttons[0].click()
        }
        reply({ success: true })
        return
      }
      const file = new File([text], typeof name === 'string' ? name : '网页引用.txt', { type: 'text/plain' })
      const input = fileInput([file]) || await openAttachmentEntry([file])
      if (!input) throw new Error('这个平台没有可用的文本附件入口')
      const transfer = new DataTransfer()
      transfer.items.add(file)
      input.files = transfer.files
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 400))
      reply({ success: true, confirmed: document.body.innerText.includes(file.name) })
    } catch (error) {
      reply({ success: false, error: error.message })
    }
  })
  let readyChecks = 0
  const announceReady = () => {
    const composer = [...document.querySelectorAll('textarea, [contenteditable="true"]')].find(element => {
      const rect = element.getBoundingClientRect()
      return !element.disabled && rect.width > 0 && rect.height > 0
    })
    if (composer) {
      clearInterval(readyTimer)
      readyObserver.disconnect()
      window.parent.postMessage({ type: 'mei-ai-ready' }, extensionOrigin)
    } else if (++readyChecks >= 40) clearInterval(readyTimer)
  }
  const readyTimer = setInterval(announceReady, 500)
  const readyObserver = new MutationObserver(announceReady)
  readyObserver.observe(document.body, { childList: true, subtree: true })
  window.addEventListener('pagehide', () => {
    window.parent.postMessage({ type: 'mei-ai-unready' }, extensionOrigin)
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted) announceReady()
  })
  announceReady()
}
