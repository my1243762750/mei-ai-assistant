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
  const aliases = new Map(providers.flatMap(provider => [provider.name, provider.id].map(name => [name.toLowerCase(), provider.id])))
  const names = [...aliases.keys()].sort((a, b) => b.length - a.length).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const ids = new Set()
  const boundary = '(^|[^a-zA-Z0-9_@.+%\\-])'
  const ending = '(?=$|[\\s，。！？、；：,.!?;:()（）])'
  const question = names.length ? text.replace(new RegExp(boundary + '@(' + names.join('|') + ')' + ending, 'gi'), (_, prefix, name) => {
    ids.add(aliases.get(name.toLowerCase()))
    return prefix
  }).trim() : text.trim()
  if (new RegExp(boundary + '@').test(question)) throw new Error('请通过 @ 选择已打开的平台，或删除未完成的 @')
  return { question, ids: ids.size ? [...ids] : selectedTarget === 'all' ? providers.map(item => item.id) : providers.filter(item => item.id === selectedTarget).map(item => item.id) }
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
