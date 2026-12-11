export const providers = [
  { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat/', mode: 'auto' },
  { id: 'yuanbao', name: '元宝', url: 'https://yuanbao.tencent.com/', mode: 'auto' },
  { id: 'kimi', name: 'Kimi', url: 'https://www.kimi.com/', mode: 'auto' }
]

export const externalProviders = [
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', mode: 'external' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', mode: 'external' },
  { id: 'qianwen', name: '千问', url: 'https://www.qianwen.com/', mode: 'external' }
]

export const selectionSenders = {
  'www.doubao.com': {
    inputs: ['#doc_editor [contenteditable="true"]', '.tiptap.ProseMirror[contenteditable="true"]'],
    send: 'button[data-testid="chat_input_send_button"][data-chat-action="send"][aria-disabled="false"]'
  },
  'yuanbao.tencent.com': {
    inputs: ['.ql-editor[contenteditable="true"]'],
    send: '#yuanbao-send-btn[aria-label="发送"]'
  },
  'www.kimi.com': {
    inputs: ['.chat-input-editor[contenteditable="true"]'],
    send: '.send-button-container:has(.send-icon)',
    login: '.next-sidebar-history-list__login, .login-button'
  }
}

export function hostPattern(url) {
  const parsed = new URL(url)
  return `${parsed.protocol}//${parsed.hostname}/*`
}

export async function prepareFrame(provider) {
  if (provider.id === 'doubao') return
  const match = hostPattern(provider.url)
  const id = 'mei-ai-frame-' + new URL(provider.url).hostname
  const filter = { ids: [id] }
  if ((await chrome.scripting.getRegisteredContentScripts(filter)).length) return
  try {
    await chrome.scripting.registerContentScripts([{
      id,
      matches: [match],
      js: ['ai-frame.js'],
      allFrames: true,
      persistAcrossSessions: false,
      runAt: 'document_idle'
    }])
  } catch (error) {
    if (!(await chrome.scripting.getRegisteredContentScripts(filter)).length) throw error
  }
}

export async function prepareFrames(selectedProviders) {
  const domains = new Set()
  for (const provider of selectedProviders) {
    if (await chrome.permissions.contains({ origins: [hostPattern(provider.url)] })) {
      await prepareFrame(provider)
      domains.add(new URL(provider.url).hostname)
    }
  }
  return domains
}
