export const providers = [
  { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat/', mode: 'auto' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', mode: 'auto' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', mode: 'auto' },
  { id: 'qianwen', name: '千问', url: 'https://www.qianwen.com/', mode: 'auto' },
  { id: 'yuanbao', name: '元宝', url: 'https://yuanbao.tencent.com/', mode: 'auto' },
  { id: 'kimi', name: 'Kimi', url: 'https://www.kimi.com/', mode: 'auto' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/', mode: 'auto' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', mode: 'auto' },
  { id: 'grok', name: 'Grok', url: 'https://grok.com/', mode: 'auto', experimental: true },
  { id: 'zhipu', name: '智谱清言', url: 'https://chatglm.cn/', mode: 'auto', experimental: true }
]

export async function prepareFrame(provider) {
  if (provider.id === 'doubao') return
  const domain = new URL(provider.url).hostname
  const previous = await chrome.declarativeNetRequest.getDynamicRules()
  const domains = [...new Set([...(previous.find(rule => rule.id === 1)?.condition.requestDomains || []), domain])]
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'content-security-policy', operation: 'remove' },
          { header: 'x-frame-options', operation: 'remove' }
        ]
      },
      condition: {
        requestDomains: domains,
        initiatorDomains: [chrome.runtime.id],
        resourceTypes: ['sub_frame']
      }
    }]
  })
  if (provider.id === 'deepseek') return
  const scriptId = 'mei-ai-sidepanel-frame'
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] })
  const matches = [...new Set([...(existing[0]?.matches || []), hostPattern(provider.url)])]
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [scriptId] })
  await chrome.scripting.registerContentScripts([{
    id: scriptId,
    matches,
    js: ['ai-frame.js'],
    allFrames: true,
    persistAcrossSessions: false,
    runAt: 'document_idle'
  }])
}

export function hostPattern(url) {
  const parsed = new URL(url)
  return `${parsed.protocol}//${parsed.hostname}/*`
}

export async function prepareFrames(selectedProviders) {
  const granted = []
  for (const provider of selectedProviders) {
    if (await chrome.permissions.contains({ origins: [hostPattern(provider.url)] })) {
      granted.push(provider)
    }
  }
  const domains = [...new Set(granted.map(provider => new URL(provider.url).hostname))]
  const frameDomains = domains.filter(domain => domain !== 'www.doubao.com')
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [2],
    addRules: frameDomains.length ? [{
      id: 2,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'content-security-policy', operation: 'remove' },
          { header: 'x-frame-options', operation: 'remove' }
        ]
      },
      condition: {
        requestDomains: frameDomains,
        initiatorDomains: [chrome.runtime.id],
        resourceTypes: ['sub_frame']
      }
    }] : []
  })
  const scriptId = 'mei-ai-auto-frames'
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] })
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [scriptId] })
  const dynamic = granted.filter(provider => !['doubao', 'deepseek'].includes(provider.id))
  if (dynamic.length) {
    await chrome.scripting.registerContentScripts([{
      id: scriptId,
      matches: dynamic.map(provider => hostPattern(provider.url)),
      js: ['ai-frame.js'],
      allFrames: true,
      persistAcrossSessions: false,
      runAt: 'document_idle'
    }])
  }
  return new Set(domains)
}
