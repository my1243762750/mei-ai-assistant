import { selectionSenders } from './src/providers.js'
import { comparableText, currentText, findInput, replaceDraft } from './src/send-dom.js'

function comparableDraft(text) {
  return comparableText(text).replace(/[ \t]+/g, ' ')
}

function needsLogin(sender) {
  if (document.querySelector(sender.login || '[data-placeholder*="请登录"]')) return true
  if (location.hostname === 'www.doubao.com' && new URLSearchParams(location.search).get('from_logout') === '1') return true
  return [...document.querySelectorAll('button, a, [role="button"]')].some(element =>
    element.getClientRects().length && /^(登录|立即登录|登录豆包|log in|sign in)$/i.test((element.getAttribute('aria-label') || element.textContent).trim())
  )
}

function getSendButton(sender) {
  const buttons = [...document.querySelectorAll(sender.send)]
    .filter(button => button.getClientRects().length && !button.disabled &&
      button.getAttribute('aria-disabled') !== 'true' && !String(button.className).includes('--disabled'))
  return buttons.length === 1 ? buttons[0] : null
}

async function prepareDoubaoScreenshot(bytes) {
  const sender = selectionSenders['www.doubao.com']
  if (needsLogin(sender)) throw new Error('请先登录豆包，也可复制截图。')
  const input = findInput(sender.inputs)
  const attachments = '[data-testid="attachment_area"] [data-testid^="attachment-"][role="button"]'
  if (!input || input.readOnly || input.getAttribute('aria-disabled') === 'true') {
    throw new Error('豆包输入框尚未就绪。')
  }
  if (comparableDraft(currentText(input)) || document.querySelector(attachments)) {
    throw new Error('豆包已有草稿或附件，请处理后再试。')
  }

  const text = '请解释这张截图中的内容。'
  replaceDraft(input, text)
  if (comparableDraft(currentText(input)) !== text) throw new Error('未能写入提问，请复制截图后手动发送。')
  const name = '截图-' + crypto.randomUUID().slice(0, 8) + '.png'
  const clipboardData = new DataTransfer()
  clipboardData.items.add(new File([bytes], name, { type: 'image/png' }))
  input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))

  function readyButton() {
    const card = document.querySelector('[data-testid="attachment-image-card"][aria-label="' + name + '"]')
    if (card?.querySelector('[data-testid="attachment-delete-btn"]') &&
        !card.querySelector('[role="progressbar"], [aria-busy="true"], [class*="loading" i], [class*="uploading" i]') &&
        [...card.querySelectorAll('img[alt="image"]')].some(image => image.complete && image.naturalWidth > 0) &&
        document.querySelectorAll(attachments).length === 1) return getSendButton(sender)
    return null
  }

  const deadline = Date.now() + 16000
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 160))
    if (!input.isConnected || comparableDraft(currentText(input)) !== text || needsLogin(sender)) {
      throw new Error('豆包页面或草稿有变化，请在网页中检查。')
    }
    if (readyButton()) {
      const expires = Date.now() + 5000
      return () => {
        const button = readyButton()
        if (Date.now() > expires || needsLogin(sender) || !input.isConnected ||
            comparableDraft(currentText(input)) !== text || !button) {
          throw new Error('截图或输入框已变化，请在豆包中检查。')
        }
        button.click()
      }
    }
  }
  throw new Error('未确认截图上传完成，请检查豆包附件。')
}

const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')
if (window.top !== window && window.parent === window.top &&
    location.ancestorOrigins?.[0] === extensionOrigin && !window.__meiAiFrameInitialized) {
  window.__meiAiFrameInitialized = true
  let pendingScreenshot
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

    const { type, requestId, text, name, bytes, token } = event.data || {}
    if (!['mei-ai-attach', 'mei-ai-send-selection', 'mei-ai-prepare-screenshot', 'mei-ai-commit-screenshot'].includes(type)) return
    if (typeof requestId !== 'string') return
    if ((type === 'mei-ai-attach' || type === 'mei-ai-send-selection') && (typeof text !== 'string' || !text.trim())) return
    const reply = payload => window.parent.postMessage({ type: type + '-result', requestId, ...payload }, extensionOrigin)
    try {
      if (type === 'mei-ai-commit-screenshot') {
        if (pendingScreenshot?.token !== token || !pendingScreenshot) throw new Error('截图已失效，请重新框选。')
        const { commit } = pendingScreenshot
        pendingScreenshot = null
        commit()
        reply({ success: true })
        return
      }
      if (type === 'mei-ai-prepare-screenshot') {
        if (location.hostname !== 'www.doubao.com') throw new Error('当前平台请复制截图后手动发送。')
        if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) {
          throw new Error('截图过大或无效，请重选较小区域。')
        }
        pendingScreenshot = null
        const commit = await prepareDoubaoScreenshot(bytes)
        pendingScreenshot = { token: requestId, commit }
        reply({ success: true, token: requestId })
        return
      }
      if (type === 'mei-ai-send-selection') {
        const sender = selectionSenders[location.hostname]
        if (!sender) throw new Error('这个平台请在原网站粘贴发送。')
        if (needsLogin(sender)) throw new Error('请先登录当前 AI，原文已保留。')
        const input = findInput(sender.inputs)
        if (!input || input.readOnly || input.getAttribute('aria-disabled') === 'true') {
          throw new Error('当前 AI 输入框尚未就绪，原文已保留。')
        }
        if (comparableDraft(currentText(input))) throw new Error('当前 AI 有未发送的草稿，原文已保留。')
        const expected = comparableDraft(text)
        if (input.matches('[data-lexical-editor="true"]')) {
          input.focus()
          const clipboardData = new DataTransfer()
          clipboardData.setData('text/plain', text)
          input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
        } else {
          replaceDraft(input, text)
        }
        await new Promise(resolve => setTimeout(resolve, 180))
        if (!input.isConnected || comparableDraft(currentText(input)) !== expected) {
          throw new Error('未能确认输入框内容，可复制后手动发送。')
        }
        if (needsLogin(sender)) throw new Error('请先登录当前 AI，原文已保留。')
        const button = getSendButton(sender)
        if (!button) throw new Error('文字已填入，发送按钮尚未就绪，请在 AI 网页中检查。')
        button.click()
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
