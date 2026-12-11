chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  if (Number.isInteger(tab.windowId)) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error)
})

const selectionMenu = 'explain-selection'
const sendSelectionMenu = 'send-selection-doubao'
const selectionContexts = {
  contexts: ['selection'],
  documentUrlPatterns: ['https://*/*', 'http://*/*']
}
let selectionWrite = Promise.resolve()
const queueSelectionWrite = action => {
  selectionWrite = selectionWrite.catch(() => {}).then(action)
  return selectionWrite
}

function updateSelectionMenus(providerId) {
  const direct = providerId === 'doubao'
  chrome.contextMenus.update(selectionMenu, { visible: !direct }, () => { void chrome.runtime.lastError })
  chrome.contextMenus.update(sendSelectionMenu, { visible: direct }, () => { void chrome.runtime.lastError })
}

chrome.runtime.onInstalled.addListener(async () => {
  const { sidepanelProviderId } = await chrome.storage.local.get({ sidepanelProviderId: 'doubao' })
  const direct = sidepanelProviderId === 'doubao'
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ ...selectionContexts, id: selectionMenu, title: '用 AI 解释选中文字', visible: !direct })
    chrome.contextMenus.create({ ...selectionContexts, id: sendSelectionMenu, title: '用豆包解释并发送', visible: direct })
  })
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.sidepanelProviderId) {
    updateSelectionMenus(changes.sidepanelProviderId.newValue || 'doubao')
  }
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (![selectionMenu, sendSelectionMenu].includes(info.menuItemId) || !info.selectionText?.trim() || !Number.isInteger(tab?.windowId)) return
  const key = 'selection:' + tab.windowId
  const selection = { id: crypto.randomUUID(), text: info.selectionText, send: info.menuItemId === sendSelectionMenu ? 'pending' : null }
  const write = queueSelectionWrite(() => chrome.storage.session.set({ [key]: selection }))
  const open = chrome.sidePanel.open({ windowId: tab.windowId })
  Promise.all([write, open]).catch(console.error)
})

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('sidepanel.html') ||
      !['forget-selection', 'claim-selection-send'].includes(message?.type) ||
      !Number.isInteger(message.windowId) || typeof message.id !== 'string') return
  const key = 'selection:' + message.windowId
  queueSelectionWrite(async () => {
    const stored = await chrome.storage.session.get(key)
    const item = stored[key]
    if (item?.id !== message.id) return false
    if (message.type === 'forget-selection') {
      await chrome.storage.session.remove(key)
      return true
    }
    if (item.send !== 'pending') return false
    await chrome.storage.session.set({ [key]: { ...item, send: 'claimed' } })
    return true
  }).then(reply, () => reply(false))
  return true
})

chrome.windows.onRemoved.addListener(windowId => {
  queueSelectionWrite(() => chrome.storage.session.remove('selection:' + windowId)).catch(console.error)
})
