chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })

async function openWorkspace(windowId) {
  const options = Number.isInteger(windowId) ? { windowId } : {}
  const legacy = !chrome.sidePanel.close
  try {
    if (legacy) await chrome.sidePanel.setOptions({ enabled: false })
    else {
      const currentWindow = Number.isInteger(windowId) ? windowId : (await chrome.windows.getCurrent()).id
      await chrome.sidePanel.close({ windowId: currentWindow })
    }
    await chrome.tabs.create({ ...options, url: chrome.runtime.getURL('workspace.html') })
  } finally {
    if (legacy) await chrome.sidePanel.setOptions({ enabled: true })
  }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.type !== 'mei-ai-open-workspace') return
  if (sender.url !== chrome.runtime.getURL('sidepanel.html') || !Number.isInteger(message.windowId)) return
  openWorkspace(message.windowId).then(() => reply({ ok: true }), () => reply({ ok: false }))
  return true
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'mei-ai-context', title: '发送到多 AI 工作台', contexts: ['selection', 'link'] })
  })
})
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'mei-ai-context') return
  const text = info.selectionText || info.linkUrl
  if (!text) return
  await chrome.storage.session.set({ workspaceContext: `${text.slice(0, 12000)}\n\n来源：${tab?.url || info.pageUrl || ''}` })
  await openWorkspace(tab?.windowId)
})
chrome.commands.onCommand.addListener(command => {
  if (command === 'open-workspace') openWorkspace().catch(() => {})
})
