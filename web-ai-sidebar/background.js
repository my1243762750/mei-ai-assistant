chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  if (Number.isInteger(tab.windowId)) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error)
})

async function openWorkspace(windowId) {
  const currentWindow = Number.isInteger(windowId) ? windowId : (await chrome.windows.getCurrent()).id
  await chrome.tabs.create({ windowId: currentWindow, url: chrome.runtime.getURL('workspace.html') })
  if (chrome.sidePanel.close) await chrome.sidePanel.close({ windowId: currentWindow }).catch(() => {})
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.type !== 'mei-ai-open-workspace') return
  if (sender.url !== chrome.runtime.getURL('sidepanel.html') || !Number.isInteger(message.windowId)) return
  openWorkspace(message.windowId).then(() => reply({ ok: true }), () => reply({ ok: false }))
  return true
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'mei-ai-context', title: '在多 AI 工作台起草问题', contexts: ['selection', 'link'] })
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
