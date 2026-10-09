import { sendToDoubao } from './src/doubao.js'
import { sendToDeepseek } from './src/deepseek.js'
import { sendGeneric } from './src/generic.js'

if (window.top !== window) {
  const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')
  const senders = {
    'www.doubao.com': sendToDoubao,
    'chat.deepseek.com': sendToDeepseek,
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

    if (event.data?.type !== 'mei-ai-attach') return

    const { requestId, text } = event.data
    const findInput = () => [...document.querySelectorAll('input[type="file"]')].find(element =>
      !element.disabled && (!element.accept || /\.txt|text\/plain|text\/\*|\*/i.test(element.accept))
    )
    let input = findInput()
    if (!input) {
      const trigger = [...document.querySelectorAll('button, [role="button"]')].find(element =>
        /上传|附件|文件|upload|attach/i.test(`${element.getAttribute('aria-label') || ''} ${element.getAttribute('title') || ''}`)
      )
      trigger?.click()
      await new Promise(resolve => setTimeout(resolve, 250))
      input = findInput()
    }

    if (!input) {
      window.parent.postMessage({ type: 'mei-ai-attach-result', requestId, success: false }, extensionOrigin)
      return
    }

    try {
      const file = new File([text], 'current-page.txt', { type: 'text/plain' })
      const transfer = new DataTransfer()
      transfer.items.add(file)
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      window.parent.postMessage({ type: 'mei-ai-attach-result', requestId, success: true }, extensionOrigin)
    } catch {
      window.parent.postMessage({ type: 'mei-ai-attach-result', requestId, success: false }, extensionOrigin)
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
      window.parent.postMessage({ type: 'mei-ai-ready' }, extensionOrigin)
    } else if (++readyChecks >= 40) clearInterval(readyTimer)
  }
  const readyTimer = setInterval(announceReady, 500)
  announceReady()
}
