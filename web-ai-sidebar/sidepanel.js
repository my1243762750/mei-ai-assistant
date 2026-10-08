const sites = {
  doubao: 'https://www.doubao.com/chat/',
  deepseek: 'https://chat.deepseek.com/'
}

document.querySelectorAll('nav button').forEach(button => {
  button.addEventListener('click', async () => {
    const selected = button.dataset.site
    document.querySelectorAll('nav button').forEach(item => {
      item.setAttribute('aria-pressed', String(item === button))
    })
    document.querySelectorAll('iframe').forEach(frame => {
      frame.hidden = frame.id !== selected
    })
    document.getElementById('open-site').href = sites[selected]
    const error = document.getElementById('error')
    error.hidden = true
    document.getElementById('include-page').checked = false
    document.getElementById('context-status').hidden = true
    if (selected !== 'deepseek') return

    try {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [1],
        addRules: [{
          id: 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [{ header: 'content-security-policy', operation: 'remove' }]
          },
          condition: {
            requestDomains: ['chat.deepseek.com'],
            initiatorDomains: [chrome.runtime.id],
            resourceTypes: ['sub_frame']
          }
        }]
      })
      const frame = document.getElementById('deepseek')
      if (!frame.hasAttribute('src')) frame.src = frame.dataset.src
    } catch {
      document.getElementById('deepseek').hidden = true
      error.hidden = false
    }
  })
})

const pageToggle = document.getElementById('include-page')
const contextStatus = document.getElementById('context-status')

pageToggle.addEventListener('change', async () => {
  if (!pageToggle.checked) {
    contextStatus.textContent = '已取消引用；已添加的附件请在 AI 页面中删除'
    contextStatus.hidden = false
    return
  }

  contextStatus.textContent = '正在读取当前网页…'
  contextStatus.hidden = false
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) throw new Error('找不到当前标签页')
    if (!/^https?:\/\//.test(tab.url || '')) throw new Error('浏览器内置页不能引用，请打开普通网页')

    const url = new URL(tab.url)
    const granted = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] })
    if (!granted) throw new Error('未授予当前网站的读取权限')

    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection()?.toString().trim()
        const body = document.querySelector('article, main, [role="main"]') || document.body
        const text = selection || body.innerText.trim()
        return {
          title: document.title,
          url: location.href,
          text: text.slice(0, 12000),
          truncated: text.length > 12000
        }
      }
    })
    const page = result.result
    if (!page?.text) throw new Error('当前网页没有可读取的文字')
    const text = `标题：${page.title}\n网址：${page.url}\n内容：\n${page.text}${page.truncated ? '\n（内容已截取前 12000 字）' : ''}`
    await attachToAi(text)
    contextStatus.textContent = '已尝试添加网页附件；确认附件显示后输入问题并发送'
  } catch (error) {
    pageToggle.checked = false
    contextStatus.textContent = error.message || '引用失败，请重试'
  }
})

function attachToAi(text) {
  const frame = document.querySelector('iframe:not([hidden])')
  if (!frame?.hasAttribute('src')) throw new Error('请等待 AI 页面加载')

  const requestId = crypto.randomUUID()
  const origin = new URL(frame.src).origin
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onResult)
      reject(new Error('未能添加附件，请确认 AI 页面已加载'))
    }, 5000)
    function onResult(event) {
      if (event.source !== frame.contentWindow || event.origin !== origin ||
          event.data?.type !== 'mei-ai-attach-result' || event.data.requestId !== requestId) return
      clearTimeout(timeout)
      window.removeEventListener('message', onResult)
      if (event.data.success) resolve()
      else reject(new Error('此 AI 页面没有找到文件上传入口'))
    }
    window.addEventListener('message', onResult)
    frame.contentWindow.postMessage({ type: 'mei-ai-attach', requestId, text }, origin)
  })
}
