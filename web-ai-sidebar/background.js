chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  if (Number.isInteger(tab.windowId)) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error)
})

const selectionMenu = 'send-selection'
const screenshotMenu = 'capture-region'
let selectionWrite = Promise.resolve()
const queueSelectionWrite = action => {
  selectionWrite = selectionWrite.catch(() => {}).then(action)
  return selectionWrite
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: selectionMenu,
      title: '解释选中文字并发送给侧栏 AI',
      contexts: ['selection'],
      documentUrlPatterns: ['https://*/*', 'http://*/*']
    })
    chrome.contextMenus.create({
      id: screenshotMenu,
      title: '框选截图…',
      contexts: ['page'],
      documentUrlPatterns: ['https://*/*', 'http://*/*']
    })
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!Number.isInteger(tab?.windowId)) return
  const id = crypto.randomUUID()
  let key
  let item
  if (info.menuItemId === screenshotMenu && Number.isInteger(tab.id) && /^https?:\/\//.test(tab.url || info.pageUrl || '')) {
    key = 'screenshot:' + tab.windowId
    item = { id, tabId: tab.id, url: tab.url || info.pageUrl }
  } else if (info.menuItemId === selectionMenu && info.selectionText?.trim()) {
    key = 'selection:' + tab.windowId
    item = { id, text: info.selectionText, send: 'pending' }
  } else return
  const write = queueSelectionWrite(() => chrome.storage.session.set({ [key]: item }))
  const open = chrome.sidePanel.open({ windowId: tab.windowId })
  Promise.all([write, open]).catch(console.error)
})

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('sidepanel.html') ||
      !['forget-selection', 'claim-selection-send', 'take-screenshot'].includes(message?.type) ||
      !Number.isInteger(message.windowId) || typeof message.id !== 'string') return
  const key = (message.type === 'take-screenshot' ? 'screenshot:' : 'selection:') + message.windowId
  queueSelectionWrite(async () => {
    const stored = await chrome.storage.session.get(key)
    const item = stored[key]
    if (item?.id !== message.id) return false
    if (message.type === 'forget-selection' || message.type === 'take-screenshot') {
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
  queueSelectionWrite(() => chrome.storage.session.remove(['selection:' + windowId, 'screenshot:' + windowId])).catch(console.error)
})
