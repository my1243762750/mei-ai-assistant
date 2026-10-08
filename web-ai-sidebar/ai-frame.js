if (window.top !== window) {
  const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')

  window.addEventListener('message', async event => {
    if (event.origin !== extensionOrigin || event.data?.type !== 'mei-ai-attach') return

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
}
