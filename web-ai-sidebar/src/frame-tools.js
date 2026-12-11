import { cancelPendingSend } from './send-dom.js'
import { readLatestAnswer } from './answer-reader.js'

export function installFrameTools(extensionOrigin) {
  const reply = (type, requestId, payload) => window.parent.postMessage({ type: type + '-result', requestId, ...payload }, extensionOrigin)
  let syncEnabled = false
  let applyingUntil = 0
  let lastScroll = 0
  let lastUrl = ''
  let lastScroller = null
  const scrollable = node => node instanceof Element && node.scrollHeight > node.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(node).overflowY)
  const scroller = () => {
    if (lastScroller?.isConnected && scrollable(lastScroller)) return lastScroller
    const main = document.querySelector('main, [role="main"]')
    return [...(main?.querySelectorAll('div') || [])].filter(scrollable)
      .sort((a, b) => b.clientHeight - a.clientHeight)[0] || document.scrollingElement
  }
  document.addEventListener('scroll', event => {
    if (!syncEnabled || Date.now() < applyingUntil || Date.now() - lastScroll < 80) return
    const element = event.target === document ? document.scrollingElement : event.target
    if (!(element instanceof Element) || element.scrollHeight <= element.clientHeight) return
    if (element.closest('nav, aside, textarea, [contenteditable="true"]')) return
    lastScroller = element
    lastScroll = Date.now()
    window.parent.postMessage({ type: 'mei-ai-scroll', ratio: element.scrollTop / (element.scrollHeight - element.clientHeight) }, extensionOrigin)
  }, true)
  setInterval(() => {
    if (location.href === lastUrl) return
    lastUrl = location.href
    window.parent.postMessage({ type: 'mei-ai-location', url: lastUrl }, extensionOrigin)
  }, 1000)

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== extensionOrigin) return
    const { type, requestId } = event.data || {}
    if (type === 'mei-ai-scroll-config') { syncEnabled = event.data.enabled === true; return }
    if (type === 'mei-ai-scroll-to') {
      if (!syncEnabled || !Number.isFinite(event.data.ratio)) return
      const element = scroller()
      if (element) {
        applyingUntil = Date.now() + 200
        element.scrollTop = Math.max(0, Math.min(1, event.data.ratio)) * (element.scrollHeight - element.clientHeight)
      }
      return
    }
    if (typeof requestId !== 'string') return
    if (type === 'mei-ai-latest-answer') {
      reply(type, requestId, { success: true, ...readLatestAnswer() })
      return
    }
    if (type === 'mei-ai-stop') {
      cancelPendingSend()
      const control = [...document.querySelectorAll('button, [role="button"]')].find(element => {
        const rect = element.getBoundingClientRect()
        const labels = [element.getAttribute('aria-label'), element.getAttribute('title'), element.textContent].filter(Boolean).map(value => value.trim())
        return rect.width > 0 && rect.height > 0 && !element.disabled && element.getAttribute('aria-disabled') !== 'true' &&
          (labels.some(label => /^(停止|停止生成|停止回答|停止输出|stop|stop generating|stop response|stop streaming)$/i.test(label)) || element.getAttribute('data-testid') === 'stop-button')
      })
      control?.click()
      reply(type, requestId, { success: Boolean(control), error: '未找到停止按钮，请在网页内确认' })
    }
    if (type === 'mei-ai-snapshot') {
      const selectors = ['[data-message-author-role]', '[data-testid="user-message"]', '[data-testid="assistant-message"]', '.ds-markdown', '.markdown-body', '.markdown', '.message-content']
      let nodes = []
      for (const selector of selectors) {
        nodes = [...document.querySelectorAll(selector)].filter(node => node.getBoundingClientRect().height > 0)
        if (nodes.length) break
      }
      let text = nodes.map(node => node.innerText.trim()).filter(Boolean).join('\n\n---\n\n')
      if (!text) {
        const root = document.querySelector('main, [role="main"]')
        if (root) {
          const copy = root.cloneNode(true)
          copy.querySelectorAll('nav, aside, header, footer, button, textarea, input, [contenteditable], script, style').forEach(node => node.remove())
          text = copy.textContent.trim()
        }
      }
      reply(type, requestId, { success: true, url: location.href, text: text.slice(0, 20000) })
    }
  })
}
