const builtInIds = new Set([
  'doubao', 'deepseek', 'chatgpt', 'qianwen', 'yuanbao',
  'kimi', 'claude', 'gemini', 'cursor', 'grok', 'perplexity', 'copilot',
  'zhipu', 'zai', 'qwen', 'mistral', 'minimax', 'stepfun', 'metaso'
])
const imageFormats = {
  doubao: 'png', qianwen: 'png', yuanbao: 'png',
  kimi: 'ico', claude: 'ico', cursor: 'ico', copilot: 'ico', metaso: 'ico',
  zhipu: 'png', qwen: 'png', minimax: 'png', stepfun: 'png'
}

export function providerLogo(provider) {
  const mark = document.createElement('span')
  mark.className = 'provider-mark'
  if (builtInIds.has(provider.id)) {
    const image = document.createElement('img')
    const format = imageFormats[provider.id] || 'svg'
    image.src = `icons/providers/${provider.id}.${format}`
    image.alt = ''
    image.addEventListener('error', () => { image.remove(); mark.classList.add('custom-mark'); mark.textContent = provider.name.slice(0, 2) }, { once: true })
    mark.append(image)
  } else {
    mark.classList.add('custom-mark')
    mark.textContent = provider.name.slice(0, 2)
  }
  return mark
}
