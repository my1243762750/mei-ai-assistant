import { icon, iconButton } from './ui-icons.js'
import { closeOnBackdrop } from './dialog.js'
import { normalizeWorkspace, orderedProviders, safeConversationUrl, taskMarkdown } from './workspace-store.js'

export function setupWorkspaceTools(api) {
  let prefs = normalizeWorkspace()
  let presets = []
  let prompts = []
  let tasks = []
  let activeTaskId = null
  let writeQueue = Promise.resolve()
  let busy = false
  let focusId = null
  let draftTimer
  let snapshotTimer
  const bar = document.createElement('div')
  bar.className = 'workspace-tools'
  document.querySelector('.composer-footer').insertBefore(bar, document.querySelector('.composer-hint'))
  const dialog = document.createElement('dialog')
  dialog.className = 'tools-dialog'
  closeOnBackdrop(dialog)
  document.body.append(dialog)
  const target = document.createElement('select')
  target.setAttribute('aria-label', '发送目标')
  const layout = document.createElement('select')
  layout.setAttribute('aria-label', '工作台布局')
  for (const [value, label] of [['columns', '横向并排'], ['two', '双栏'], ['three', '三栏'], ['grid', '四宫格']]) layout.add(new Option(label, value))
  bar.append(layout, target)
  const save = values => {
    writeQueue = writeQueue.catch(() => {}).then(() => chrome.storage.local.set(values)).catch(() => api.status('本地保存失败，请检查浏览器存储空间'))
    return writeQueue
  }
  const button = (parent, symbol, label, action) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'secondary icon-control'
    iconButton(element, symbol, label)
    element.addEventListener('click', action)
    parent.append(element)
    return element
  }
  const show = (title, compact = false) => {
    dialog.classList.toggle('compact-dialog', compact)
    dialog.replaceChildren()
    const heading = document.createElement('div')
    heading.className = 'dialog-heading'
    const h = document.createElement('h2')
    h.textContent = title
    heading.append(h)
    button(heading, 'close', '关闭', () => dialog.close())
    dialog.append(heading)
    if (!dialog.open) dialog.showModal()
  }
  const note = text => {
    const p = document.createElement('p')
    p.textContent = text
    dialog.append(p)
    return p
  }
  const listRow = (title, detail) => {
    const row = document.createElement('div')
    row.className = 'tool-row'
    const text = document.createElement('div')
    const name = document.createElement('strong')
    name.textContent = title
    const small = document.createElement('small')
    small.textContent = detail
    text.append(name, small)
    row.append(text)
    dialog.append(row)
    return row
  }
  const textField = (placeholder, multiline = false) => {
    const field = document.createElement(multiline ? 'textarea' : 'input')
    field.placeholder = placeholder
    field.setAttribute('aria-label', placeholder)
    field.required = true
    if (!multiline) field.maxLength = 60
    return field
  }
  const apply = () => {
    document.documentElement.dataset.theme = prefs.theme
    api.container.dataset.layout = prefs.layout
    layout.value = prefs.layout
    const order = api.active().map(provider => provider.id)
    for (const entry of api.frames.values()) {
      entry.section.style.order = String(order.indexOf(entry.provider.id))
      entry.section.hidden = Boolean(focusId && focusId !== entry.provider.id)
      entry.section.classList.toggle('focused', focusId === entry.provider.id)
      entry.focusButton?.setAttribute('aria-pressed', String(focusId === entry.provider.id))
      if (entry.ready) entry.frame.contentWindow?.postMessage({ type: 'mei-ai-scroll-config', enabled: prefs.syncScroll }, new URL(entry.provider.url).origin)
    }
    api.container.classList.toggle('has-focus', Boolean(focusId))
  }
  const savePrefs = () => save({ workspacePreferences: prefs })
  layout.addEventListener('change', () => { prefs.layout = layout.value; apply(); savePrefs() })
  button(bar, 'history', '历史与收藏', showResources)
  const stopButton = button(bar, 'stop', '停止所有平台生成', async () => {
    api.cancelSubmission()
    const results = await Promise.allSettled([...api.frames.values()].filter(entry => entry.ready).map(entry => api.request(entry, 'mei-ai-stop', {})))
    const stopped = results.filter(item => item.status === 'fulfilled').length
    api.status(stopped ? `已点击 ${stopped} 个平台的停止按钮；其余平台请在网页内确认` : '没有找到可用的停止按钮，请在各平台网页内确认')
  })
  stopButton.hidden = true
  button(bar, 'settings', '设置', showSettings)

  function showResources() {
    show('历史与收藏', true)
    const actions = [
      ['history', '任务记录', () => showTasks()],
      ['bookmark', '提示词收藏', showPrompts],
      ['layers', '平台组合', showPresets],
      ['download', '保存当前回答并导出 Markdown', async () => {
        if (!activeTaskId) return api.status('先发送问题，再保存当前回答')
        await captureTask()
        const task = tasks.find(item => item.id === activeTaskId)
        if (task) { download(task); dialog.close() }
      }],
      ['plus', '全部新建对话', () => {
        if (busy) return
        activeTaskId = null
        focusId = null
        api.newChats()
        apply()
        dialog.close()
        api.status('已为选中的平台打开新对话')
      }]
    ]
    for (const [symbol, label, action] of actions) {
      const item = button(dialog, symbol, label, action)
      item.className = 'resource-action'
      const text = document.createElement('span')
      text.textContent = label
      item.append(text, icon('right'))
    }
  }

  function showSettings() {
    show('设置', true)
    const theme = document.createElement('select')
    theme.id = 'workspace-theme'
    theme.setAttribute('aria-label', '外观主题')
    for (const [value, label] of [['light', '浅色'], ['dark', '深色'], ['auto', '跟随系统']]) theme.add(new Option(label, value))
    theme.value = prefs.theme
    theme.addEventListener('change', () => { prefs.theme = theme.value; apply(); savePrefs() })
    const themeRow = document.createElement('label')
    themeRow.className = 'setting-row'
    themeRow.htmlFor = theme.id
    themeRow.append('外观主题', theme)
    dialog.append(themeRow)
    const sync = document.createElement('input')
    sync.type = 'checkbox'
    sync.checked = prefs.syncScroll
    sync.setAttribute('aria-label', '同步滚动')
    sync.addEventListener('change', () => { prefs.syncScroll = sync.checked; apply(); savePrefs() })
    const syncRow = document.createElement('label')
    syncRow.className = 'setting-row'
    syncRow.append('同步滚动', sync)
    dialog.append(syncRow)
    note('主题仅作用于工作台，AI 官网使用各自的外观。').className = 'setting-note'
    const shortcuts = document.createElement('section')
    shortcuts.className = 'shortcut-list'
    const heading = document.createElement('h3')
    heading.textContent = '快捷键'
    shortcuts.append(heading)
    for (const [label, keys] of [['发送', 'Enter'], ['换行', 'Shift + Enter'], ['退出聚焦', 'Esc'], ['全局发送', '⌘ / Ctrl + Shift + Enter']]) {
      const row = document.createElement('div')
      const key = document.createElement('kbd')
      key.textContent = keys
      row.append(label, key)
      shortcuts.append(row)
    }
    dialog.append(shortcuts)
    note('扩展快捷键可在浏览器的“扩展 → 键盘快捷方式”中修改。').className = 'setting-note'
  }

  function showPresets() {
    show('平台组合')
    note('保存当前平台选择与布局，例如“日常问答”“写代码”。')
    for (const preset of presets) {
      const names = preset.ids.map(id => api.providers().find(item => item.id === id)?.name).filter(Boolean)
      const row = listRow(preset.name, names.join(' · '))
      button(row, 'check', '使用 ' + preset.name, async () => {
        if (busy) return
        const ids = preset.ids.filter(id => api.providers().some(item => item.id === id))
        if (!ids.length) return api.status('这个组合中的平台已经被删除')
        const origins = [...new Set(ids.map(id => new URL(api.providers().find(item => item.id === id).url).origin + '/*'))]
        const granted = await chrome.permissions.request({ origins }).catch(() => false)
        if (!granted) return api.status('未获得组合内全部站点权限，已保留当前选择')
        prefs.layout = preset.layout
        prefs.order = preset.ids
        await savePrefs()
        await api.select(ids)
        apply()
        dialog.close()
      })
      button(row, 'trash', '删除 ' + preset.name, () => { presets = presets.filter(item => item.id !== preset.id); save({ workspacePresets: presets }); showPresets() })
    }
    const form = document.createElement('form')
    form.className = 'tool-form'
    const name = textField('组合名称')
    const submit = document.createElement('button')
    submit.textContent = '保存当前组合'
    form.append(name, submit)
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (!name.value.trim() || !api.active().length) return
      if (presets.length >= 30) return api.status('最多保存 30 个平台组合')
      presets.push({ id: crypto.randomUUID(), name: name.value.trim(), ids: api.active().map(item => item.id), layout: prefs.layout })
      save({ workspacePresets: presets })
      showPresets()
    })
    dialog.append(form)
  }

  function showPrompts() {
    show('提示词收藏')
    for (const prompt of prompts) {
      const row = listRow(prompt.name, prompt.text.slice(0, 100))
      button(row, 'check', '使用 ' + prompt.name, () => {
        api.input.value = prompt.text
        api.input.dispatchEvent(new Event('input'))
        dialog.close()
        api.input.focus()
      })
      button(row, 'trash', '删除 ' + prompt.name, () => { prompts = prompts.filter(item => item.id !== prompt.id); save({ workspacePrompts: prompts }); showPrompts() })
    }
    const form = document.createElement('form')
    form.className = 'tool-form'
    const name = textField('提示词名称')
    const text = textField('提示词内容', true)
    text.maxLength = 12000
    text.value = api.input.value
    const submit = document.createElement('button')
    submit.textContent = '收藏提示词'
    form.append(name, text, submit)
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (!name.value.trim() || !text.value.trim()) return
      if (prompts.length >= 100) return api.status('最多收藏 100 条提示词')
      prompts.push({ id: crypto.randomUUID(), name: name.value.trim(), text: text.value.trim() })
      save({ workspacePrompts: prompts })
      showPrompts()
    })
    dialog.append(form)
  }

  function download(task) {
    const url = URL.createObjectURL(new Blob([taskMarkdown(task)], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `多AI-${new Date(task.createdAt).toISOString().slice(0, 10)}.md`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function showTasks(query = '') {
    show('任务记录')
    note('仅在本机保存最近 30 次提问、对话链接与手动保存的回答。附件仅保留名称，恢复后需重新选择。')
    const search = textField('搜索问题或平台')
    search.required = false
    search.value = query
    search.addEventListener('input', () => {
      for (const row of dialog.querySelectorAll('[data-search]')) row.hidden = !row.dataset.search.includes(search.value.toLowerCase())
    })
    dialog.append(search)
    if (!tasks.length) note('还没有任务，发送第一个问题后会自动记录。')
    for (const task of tasks) {
      const row = listRow(task.title, new Date(task.createdAt).toLocaleString('zh-CN') + ' · ' + task.providers.map(item => item.name).join(' / '))
      row.dataset.search = (task.question + task.providers.map(item => item.name).join()).toLowerCase()
      row.hidden = !row.dataset.search.includes(query.toLowerCase())
      button(row, 'external', '恢复任务', async () => {
        if (busy) return
        const available = task.providers.filter(item => api.providers().some(provider => provider.id === item.id))
        if (!available.length) return api.status('记录中的平台已经被删除')
        const origins = available.map(item => new URL(api.providers().find(provider => provider.id === item.id).url).origin + '/*')
        const granted = await chrome.permissions.request({ origins: [...new Set(origins)] }).catch(() => false)
        if (!granted) return api.status('恢复任务需要对应平台的站点权限')
        await api.select(available.map(item => item.id))
        for (const item of available) {
          const entry = api.frames.get(item.id)
          api.navigate(entry, safeConversationUrl(item.url, entry.provider), task.question)
        }
        activeTaskId = task.id
        focusId = null
        api.input.value = task.question
        api.clearAttachments()
        api.input.dispatchEvent(new Event('input'))
        apply()
        dialog.close()
        api.status('已恢复对话链接；问题作为草稿保留，附件需重新选择')
      })
      button(row, 'download', '导出任务', () => download(task))
      button(row, 'trash', '删除任务', () => { tasks = tasks.filter(item => item.id !== task.id); save({ workspaceTasks: tasks }); showTasks(search.value) })
    }
  }

  async function captureTask() {
    const task = tasks.find(item => item.id === activeTaskId)
    if (!task) return
    let count = 0
    await Promise.allSettled(task.providers.map(async item => {
      const entry = api.frames.get(item.id)
      if (!entry?.ready) return
      const result = await api.request(entry, 'mei-ai-snapshot', {})
      item.url = safeConversationUrl(result.url, entry.provider)
      if (result.text) { item.snapshot = result.text.slice(0, 20000); count++ }
    }))
    await save({ workspaceTasks: tasks })
    api.status(count ? `已保存 ${count} 个平台当前对话的文字；请检查导出内容是否完整` : '未能提取回答，已保留问题和对话链接')
  }

  api.input.addEventListener('input', () => {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => save({ workspaceDraft: api.input.value.slice(0, 50000) }), 300)
  })
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return
    if (event.key === 'Escape' && focusId) { focusId = null; apply() }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && event.shiftKey && !event.isComposing) {
      event.preventDefault()
      if (!busy) api.submit()
    }
  })
  window.addEventListener('message', event => {
    const source = [...api.frames.values()].find(entry => entry.frame.contentWindow === event.source && new URL(entry.provider.url).origin === event.origin)
    if (!source) return
    if (event.data?.type === 'mei-ai-location') {
      source.conversationUrl = safeConversationUrl(event.data.url, source.provider)
      clearTimeout(snapshotTimer)
      snapshotTimer = setTimeout(() => {
        const task = tasks.find(item => item.id === activeTaskId)
        if (!task) return
        for (const item of task.providers) item.url = api.frames.get(item.id)?.conversationUrl || item.url
        save({ workspaceTasks: tasks })
      }, 500)
    }
    if (event.data?.type === 'mei-ai-scroll' && prefs.syncScroll && Number.isFinite(event.data.ratio)) {
      for (const entry of api.frames.values()) {
        if (entry !== source && entry.ready && !entry.section.hidden) entry.frame.contentWindow?.postMessage({ type: 'mei-ai-scroll-to', ratio: Math.max(0, Math.min(1, event.data.ratio)) }, new URL(entry.provider.url).origin)
      }
    }
  })
  return {
    target,
    frameReady: apply,
    order: items => orderedProviders(items, prefs.order),
    async initialize() {
      const stored = await chrome.storage.local.get({ workspacePreferences: {}, workspacePresets: [], workspacePrompts: [], workspaceTasks: [], workspaceDraft: '' })
      prefs = normalizeWorkspace(stored.workspacePreferences)
      presets = Array.isArray(stored.workspacePresets) ? stored.workspacePresets.filter(item => typeof item.name === 'string' && Array.isArray(item.ids)).slice(0, 30) : []
      prompts = Array.isArray(stored.workspacePrompts) ? stored.workspacePrompts.filter(item => typeof item.name === 'string' && typeof item.text === 'string').slice(0, 100) : []
      tasks = Array.isArray(stored.workspaceTasks) ? stored.workspaceTasks.filter(item => typeof item.question === 'string' && Array.isArray(item.providers)).slice(0, 30) : []
      if (typeof stored.workspaceDraft === 'string') api.input.value = stored.workspaceDraft
      const context = await chrome.storage.session.get('workspaceContext')
      if (typeof context.workspaceContext === 'string') {
        api.input.value = context.workspaceContext
        await chrome.storage.session.remove('workspaceContext')
      }
      apply()
    },
    refresh() {
      const previous = target.value
      target.replaceChildren(new Option('全部选中平台', 'all'))
      for (const provider of api.active()) target.add(new Option(provider.name, provider.id))
      target.value = [...target.options].some(item => item.value === previous) ? previous : 'all'
      if (!api.frames.has(focusId)) focusId = null
      apply()
    },
    decorate(entry, actions) {
      entry.focusButton = button(actions, 'maximize', '聚焦 ' + entry.provider.name, () => { focusId = focusId === entry.provider.id ? null : entry.provider.id; apply() })
      for (const [offset, symbol, label] of [[-1, 'left', '前移'], [1, 'right', '后移']]) button(actions, symbol, label + entry.provider.name, () => {
        const ids = api.active().map(item => item.id)
        const index = ids.indexOf(entry.provider.id)
        const next = index + offset
        if (next < 0 || next >= ids.length) return
        ;[ids[index], ids[next]] = [ids[next], ids[index]]
        prefs.order = ids
        savePrefs()
        apply()
      })
    },
    setBusy(value) {
      busy = value
      stopButton.hidden = !value
      layout.disabled = target.disabled = value
      for (const element of bar.querySelectorAll('button')) element.disabled = value && element.title !== '停止所有平台生成'
    },
    async record(question, entries, files) {
      const task = { id: crypto.randomUUID(), title: question.slice(0, 80), question, createdAt: Date.now(), files: files.map(file => ({ name: file.name })), providers: entries.map(entry => ({ id: entry.provider.id, name: entry.provider.name, url: entry.conversationUrl || entry.provider.url })) }
      tasks = [task, ...tasks].slice(0, 30)
      activeTaskId = task.id
      await save({ workspaceTasks: tasks })
    },
    saveDraft() { clearTimeout(draftTimer); save({ workspaceDraft: api.input.value.slice(0, 50000) }) }
  }
}
