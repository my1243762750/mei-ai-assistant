export const providers = [
  { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat/' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/' }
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
