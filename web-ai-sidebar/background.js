chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  if (Number.isInteger(tab.windowId)) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error)
})

const selectionMenu = 'explain-selection'
let selectionWrite = Promise.resolve()
const queueSelectionWrite = action => {
  selectionWrite = selectionWrite.catch(() => {}).then(action)
  return selectionWrite
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: selectionMenu,
    title: '用 AI 解释选中文字',
    contexts: ['selection'],
    documentUrlPatterns: ['https://*/*', 'http://*/*']
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== selectionMenu || !info.selectionText?.trim() || !Number.isInteger(tab?.windowId)) return
  const key = 'selection:' + tab.windowId
  const selection = { id: crypto.randomUUID(), text: info.selectionText }
  const write = queueSelectionWrite(() => chrome.storage.session.set({ [key]: selection }))
  const open = chrome.sidePanel.open({ windowId: tab.windowId })
  Promise.all([write, open]).catch(console.error)
})

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('sidepanel.html') || message?.type !== 'forget-selection' ||
      !Number.isInteger(message.windowId) || typeof message.id !== 'string') return
  const key = 'selection:' + message.windowId
  queueSelectionWrite(async () => {
    const stored = await chrome.storage.session.get(key)
    if (stored[key]?.id === message.id) await chrome.storage.session.remove(key)
  }).then(() => reply(true), () => reply(false))
  return true
})

chrome.windows.onRemoved.addListener(windowId => {
  queueSelectionWrite(() => chrome.storage.session.remove('selection:' + windowId)).catch(console.error)
})
