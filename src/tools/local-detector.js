const LOCAL_PROVIDERS = [
  {
    id: 'ollama',
    name: 'Ollama',
    icon: '🖥️',
    baseUrl: 'http://localhost:11434/api/chat',
    detectUrl: 'http://localhost:11434/api/tags',
    apiKeyLabel: 'Ollama（无需 API Key）',
    apiKeyPlaceholder: '留空即可',
    parseType: 'ollama',
  },
  {
    id: 'lm-studio',
    name: 'LM Studio',
    icon: '🖥️',
    baseUrl: 'http://localhost:1234/v1',
    detectUrl: 'http://localhost:1234/v1/models',
    apiKeyLabel: 'LM Studio（无需 API Key）',
    apiKeyPlaceholder: '留空即可',
    parseType: 'lm-studio',
  },
]

export async function detectLocalProviders() {
  const urls = LOCAL_PROVIDERS.map(p => ({
    id: p.id,
    url: p.detectUrl,
    parseType: p.parseType,
  }))

  const detected = await new Promise(resolve => {
    chrome.runtime.sendMessage({ action: 'detectLocal', urls }, resolve)
  })

  if (!detected || !Array.isArray(detected)) return []

  return detected.map(d => {
    const def = LOCAL_PROVIDERS.find(p => p.id === d.id)
    if (!def || !d.models?.length) return null
    return {
      id: def.id,
      name: def.name,
      icon: def.icon,
      baseUrl: def.baseUrl,
      apiKeyLabel: def.apiKeyLabel,
      apiKeyPlaceholder: def.apiKeyPlaceholder,
      docUrl: '',
      isLocal: true,
      models: d.models,
    }
  }).filter(Boolean)
}
