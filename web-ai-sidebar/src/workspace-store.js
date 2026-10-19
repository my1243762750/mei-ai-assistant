export const workspaceDefaults = { layout: 'columns', theme: 'light', syncScroll: false, order: [] }

export function normalizeWorkspace(value = {}) {
  return {
    layout: ['columns', 'two', 'three', 'grid'].includes(value.layout) ? value.layout : 'columns',
    theme: ['auto', 'light', 'dark'].includes(value.theme) ? value.theme : 'light',
    syncScroll: value.syncScroll === true,
    order: Array.isArray(value.order) ? [...new Set(value.order.filter(id => typeof id === 'string'))] : []
  }
}

export function orderedProviders(providers, order = []) {
  const ids = new Map(order.map((id, index) => [id, index]))
  return [...providers].sort((a, b) => (ids.get(a.id) ?? order.length) - (ids.get(b.id) ?? order.length))
}

export function resolveQuestion(text, providers, selectedTarget = 'all') {
  const match = text.match(/^@([^\s]+)\s+([\s\S]+)$/)
  if (match) {
    const provider = providers.find(item => [item.name, item.id].some(name => name.toLowerCase() === match[1].toLowerCase()))
    if (!provider) throw new Error('未找到 @ 指定的平台，请先选择该平台')
    return { question: match[2].trim(), ids: [provider.id] }
  }
  return { question: text.trim(), ids: selectedTarget === 'all' ? providers.map(item => item.id) : providers.filter(item => item.id === selectedTarget).map(item => item.id) }
}

export function taskMarkdown(task) {
  const parts = [`# ${task.title || '多 AI 对话'}`, new Date(task.createdAt).toLocaleString('zh-CN'), `## 问题\n\n${task.question}`]
  if (task.files?.length) parts.push('## 附件\n\n' + task.files.map(file => `- ${file.name}（仅记录文件名）`).join('\n'))
  for (const item of task.providers || []) {
    parts.push(`## ${item.name}\n\n${item.url}\n\n${item.snapshot || '未保存回答内容，可通过原站链接回看。'}`)
  }
  return parts.join('\n\n') + '\n'
}

export function safeConversationUrl(value, provider) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === new URL(provider.url).origin && !url.username && !url.password ? url.href : provider.url
  } catch { return provider.url }
}
