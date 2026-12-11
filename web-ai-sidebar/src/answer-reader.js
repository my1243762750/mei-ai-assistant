const answerSelectors = {
  'www.doubao.com': ['.md-box-root'],
  'chat.deepseek.com': ['.ds-assistant-message-main-content'],
  'www.kimi.com': ['.markdown-container'],
  'chatgpt.com': ['[data-turn="assistant"]', '[data-message-author-role="assistant"]', '[data-testid="assistant-message"]', '.agent-turn'],
  'claude.ai': ['[data-testid="assistant-message"]', '.font-claude-response'],
  'gemini.google.com': ['model-response .markdown', 'model-response'],
  'www.qianwen.com': ['.qwen-markdown', '.tongyi-markdown', '.markdown-body'],
  'yuanbao.tencent.com': ['.agent-chat__bubble--ai .hyc-content-md', '.agent-chat__bubble--ai', '.hyc-content-md'],
  'grok.com': ['.response-content-markdown', '[data-role="assistant"]'],
  'chatglm.cn': ['.markdown-body', '.markdown']
}

const userSelector = '[data-message-author-role="user"], [data-role="user"], [data-testid="user-message"], .ds-user-message, .user-message, .human-message, .agent-chat__bubble--human, .query-text'
const excluded = '[class*="thinking"], [class*="reasoning"], [data-testid*="thinking"], nav, aside, [contenteditable="true"]'

export function readLatestAnswer(doc = document, hostname = location.hostname) {
  const visible = element => element.getBoundingClientRect().height > 0 && doc.defaultView.getComputedStyle(element).visibility !== 'hidden'
  const chatgpt = hostname === 'chatgpt.com'
  const ignored = chatgpt ? 'nav, [contenteditable="true"], .thinking, .reasoning, [data-testid="thinking"], [data-testid^="thinking-"], [data-testid="reasoning"], [data-testid^="reasoning-"]' : excluded
  const usersSelector = userSelector + (chatgpt ? ', [data-turn="user"]' : '')
  const readable = element => {
    if (!chatgpt) return visible(element)
    for (let current = element; current; current = current.parentElement) {
      const style = doc.defaultView.getComputedStyle(current)
      if (current.hidden || current.getAttribute('aria-hidden') === 'true' || style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) || style.contentVisibility === 'hidden') return false
    }
    return true
  }
  const selectors = [...(answerSelectors[hostname] || []), '[data-message-author-role="assistant"]', '[data-testid="assistant-message"]', '[data-role="assistant"]', '.markdown-body', '.markdown', '.message-content']
  let nodes = []
  for (const selector of selectors) {
    nodes = [...doc.querySelectorAll(selector)].filter(element => readable(element) && !element.closest(ignored + ', ' + usersSelector))
    if (nodes.length) break
  }
  const last = nodes.at(-1)
  const content = element => {
    if (!element) return ''
    const copy = element.cloneNode(true)
    copy.querySelectorAll('button, textarea, input, script, style, [hidden], [aria-hidden="true"], ' + ignored).forEach(node => node.remove())
    copy.querySelectorAll('br').forEach(node => node.replaceWith('\n'))
    copy.querySelectorAll('p, div, li, pre, h1, h2, h3, h4, h5, h6, tr, blockquote').forEach(node => { node.prepend('\n'); node.append('\n') })
    return (copy.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
  }
  const users = [...doc.querySelectorAll(usersSelector)].filter(readable)
  const newerQuestion = chatgpt && last && users.some(element => last.compareDocumentPosition(element) & 4)
  const text = newerQuestion ? '' : content(last)
  const question = last ? content(users.filter(element => element.compareDocumentPosition(last) & 4).at(-1)) : ''
  const generating = [...doc.querySelectorAll('button, [role="button"]')].some(element => {
    if (!visible(element)) return false
    const labels = [element.getAttribute('aria-label'), element.getAttribute('title'), element.textContent].filter(Boolean)
    return labels.some(label => /^(停止|停止生成|停止回答|停止输出|stop|stop generating|stop response|stop streaming)$/i.test(label.trim())) || element.getAttribute('data-testid') === 'stop-button'
  })
  return { text, question, generating, tooLong: text.length > 50000 }
}

export function reviewQuestion(question, name, answer) {
  return `请复核其他 AI 对以下问题的回答。\n\n原始问题：\n${question}\n\n${name} 的回答：\n${answer}\n\n请独立检查事实、推理和遗漏，指出你同意和不同意的部分并说明依据，然后给出修正后的结论。不要为了达成一致而附和；无法核实的内容和仍存在的分歧请明确列出。`
}
