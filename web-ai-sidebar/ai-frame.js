import { sendToDoubao } from './src/doubao.js'
import { sendGeneric } from './src/generic.js'
import { installFrameTools } from './src/frame-tools.js'

const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')
if (window.top !== window && window.parent === window.top &&
    location.ancestorOrigins?.[0] === extensionOrigin && !window.__meiAiFrameInitialized) {
  window.__meiAiFrameInitialized = true
  installFrameTools(extensionOrigin)
  if (location.hostname === 'www.qianwen.com') {
    const style = document.createElement('style')
    style.textContent = '* { overscroll-behavior-x: auto !important; }'
    document.head.append(style)
  }
  if (location.hostname === 'chatglm.cn') {
    const style = document.createElement('style')
    style.textContent = `
      @media (max-width: 760px) {
        .main-resize-container.minW { min-width: 0 !important; }
        #mainchat, .component-box-new { min-width: 0 !important; max-width: 100% !important; }
        .main-chat-guide-container { width: calc(100% - 24px) !important; }
        .main-chat-guide-container .slogan-container { box-sizing: border-box; max-width: 100%; }
        .main-chat-guide-container .slogan-title { min-width: 0; overflow-wrap: anywhere; }
        #search-input-box .input-box-container { flex-wrap: wrap; gap: 8px; }
      }
    `
    document.head.append(style)
  }
  const senders = {
    'www.doubao.com': sendToDoubao,
    'www.kimi.com': question => {
      if (document.querySelector('.next-sidebar-history-list__login')) {
        throw new Error('Kimi 尚未登录，请先在网页中登录')
      }
      return sendGeneric(question, { buttons: ['.send-button-container'] })
    },
    'yuanbao.tencent.com': question => {
      if (document.querySelector('.ql-editor[data-placeholder="请登录后输入内容"]')) {
        throw new Error('元宝尚未登录，请先在网页中登录')
      }
      return sendGeneric(question, { buttons: ['#yuanbao-send-btn'] })
    }
  }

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

    if (event.data?.type === 'mei-ai-send') {
      const { requestId, question } = event.data
      if (typeof requestId !== 'string' || typeof question !== 'string' || !question.trim()) return
      try {
        const send = senders[location.hostname] || sendGeneric
        await send(question.trim())
        window.parent.postMessage({ type: 'mei-ai-send-result', requestId, success: true }, extensionOrigin)
      } catch (error) {
        window.parent.postMessage({ type: 'mei-ai-send-result', requestId, success: false, error: error.message }, extensionOrigin)
      }
      return
    }

    if (event.data?.type === 'mei-ai-attach-files') {
      const { requestId, files } = event.data
      if (typeof requestId !== 'string' || !Array.isArray(files) || !files.length) return
      let submitted = false
      try {
        const input = fileInput(files) || await openAttachmentEntry(files)
        if (!input || (files.length > 1 && !input.multiple)) throw new Error('网页没有可用的附件入口，或不支持一次上传多个文件')
        const transfer = new DataTransfer()
        for (const item of files) {
          if (typeof item.name !== 'string' || !(item.bytes instanceof ArrayBuffer)) throw new Error('附件数据无效')
          transfer.items.add(new File([item.bytes], item.name, { type: item.type || '', lastModified: item.lastModified }))
        }
        submitted = true
        input.files = transfer.files
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        window.parent.postMessage({ type: 'mei-ai-attach-files-result', requestId, success: true }, extensionOrigin)
      } catch (error) {
        window.parent.postMessage({ type: 'mei-ai-attach-files-result', requestId, success: false, error: error.message, safeToRetry: !submitted }, extensionOrigin)
      }
      return
    }

    if (event.data?.type !== 'mei-ai-attach') return

    const { requestId, text, name } = event.data
    if (typeof requestId !== 'string' || typeof text !== 'string' || !text.trim()) return
    const reply = payload => window.parent.postMessage({ type: 'mei-ai-attach-result', requestId, ...payload }, extensionOrigin)
    try {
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
