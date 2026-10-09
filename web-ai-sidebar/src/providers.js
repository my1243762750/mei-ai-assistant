export const providers = [
  { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat/', mode: 'auto' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', mode: 'auto' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', mode: 'manual' },
  { id: 'qianwen', name: '千问', url: 'https://www.qianwen.com/', mode: 'manual' },
  { id: 'yuanbao', name: '元宝', url: 'https://yuanbao.tencent.com/', mode: 'manual' },
  { id: 'kimi', name: 'Kimi', url: 'https://www.kimi.com/', mode: 'manual' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/', mode: 'manual' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', mode: 'manual' }
]

export async function prepareFrame(provider) {
  if (provider.id !== 'deepseek') return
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
}

export function hostPattern(url) {
  const parsed = new URL(url)
  return `${parsed.protocol}//${parsed.hostname}/*`
}

export async function prepareManualFrames(selectedProviders) {
  const domains = []
  for (const provider of selectedProviders.filter(item => item.mode === 'manual')) {
    if (await chrome.permissions.contains({ origins: [hostPattern(provider.url)] })) {
      domains.push(new URL(provider.url).hostname)
    }
  }
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [2],
    addRules: domains.length ? [{
      id: 2,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'content-security-policy', operation: 'remove' },
          { header: 'x-frame-options', operation: 'remove' }
        ]
      },
      condition: {
        requestDomains: [...new Set(domains)],
        initiatorDomains: [chrome.runtime.id],
        resourceTypes: ['sub_frame']
      }
    }] : []
  })
  return new Set(domains)
}
