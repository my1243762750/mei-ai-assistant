import { externalProviders, providers } from './providers.js'

export const defaultProviderIds = ['doubao', 'yuanbao']
const reservedHosts = new Set([...providers, ...externalProviders].map(item => new URL(item.url).hostname))

export function normalizeProviderUrl(value) {
  let url
  try { url = new URL(value.trim()) } catch { throw new Error('请输入完整的 HTTPS 地址') }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('平台地址必须是 HTTPS，且不能包含账号密码')
  }
  url.search = ''
  url.hash = ''
  return url.href
}

export function createCustomProvider(name, value, existing) {
  const cleanName = name.trim()
  if (!cleanName || cleanName.length > 40) throw new Error('平台名称需为 1–40 个字符')
  const url = normalizeProviderUrl(value)
  const hostname = new URL(url).hostname
  if (reservedHosts.has(hostname) || existing.some(provider => new URL(provider.url).hostname === hostname)) {
    throw new Error('这个网站已经在平台列表中')
  }
  return { id: `custom-${crypto.randomUUID()}`, name: cleanName, url, mode: 'auto' }
}

export async function loadProviderSettings() {
  const stored = await chrome.storage.local.get({ customProviders: [], selectedProviderIds: defaultProviderIds })
  const customProviders = Array.isArray(stored.customProviders) ? stored.customProviders.filter(item => {
    try {
      return typeof item.id === 'string' && item.id.startsWith('custom-') &&
        typeof item.name === 'string' && item.name.length <= 40 &&
        normalizeProviderUrl(item.url) === item.url && !reservedHosts.has(new URL(item.url).hostname)
    } catch { return false }
  }).map(item => ({ id: item.id, name: item.name, url: item.url, mode: 'auto' })) : []
  const knownIds = new Set([...providers, ...customProviders].map(item => item.id))
  const savedIds = Array.isArray(stored.selectedProviderIds) ? stored.selectedProviderIds : defaultProviderIds
  return {
    customProviders,
    selectedProviderIds: new Set(savedIds.filter(id => knownIds.has(id)))
  }
}

export function saveProviderSettings(customProviders, selectedProviderIds) {
  return chrome.storage.local.set({ customProviders, selectedProviderIds: [...selectedProviderIds] })
}
