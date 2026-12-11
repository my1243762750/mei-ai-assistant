import { providerLogo } from './provider-logos.js'

export function setupPlatformMentions(input, providers) {
  const menu = document.createElement('div')
  menu.id = 'platform-mentions'
  menu.className = 'mention-menu'
  menu.hidden = true
  menu.setAttribute('role', 'dialog')
  menu.setAttribute('aria-label', '选择本次接收平台')
  input.after(menu)
  input.setAttribute('aria-controls', menu.id)
  input.setAttribute('aria-expanded', 'false')
  let query = null
  let selected = new Set()
  let composing = false

  function close() {
    menu.hidden = true
    input.setAttribute('aria-expanded', 'false')
    query = null
  }

  function apply() {
    if (!query || !selected.size) return
    const names = providers().filter(provider => selected.has(provider.id)).map(provider => '@' + provider.name)
    if (!names.length) return close()
    const value = names.join(' ') + ' '
    const caret = query.start + value.length
    input.setRangeText(value, query.start, query.end, 'end')
    close()
    input.focus()
    input.setSelectionRange(caret, caret)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function update() {
    if (composing || input.readOnly || input.selectionStart !== input.selectionEnd) return close()
    const before = input.value.slice(0, input.selectionStart)
    const match = before.match(/(?:^|[^a-zA-Z0-9_@.+%\-])@([^\s@]*)$/)
    if (!match) return close()
    const start = before.lastIndexOf('@')
    if (query?.start !== start) selected = new Set()
    query = { start, end: input.selectionStart }
    const search = match[1].toLowerCase()
    const candidates = providers().filter(provider => [provider.name, provider.id].some(name => name.toLowerCase().includes(search)))
    menu.replaceChildren()
    const heading = document.createElement('strong')
    heading.textContent = '选择接收平台 · 可多选'
    menu.append(heading)
    const list = document.createElement('div')
    list.className = 'mention-options'
    for (const provider of candidates) {
      const label = document.createElement('label')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.value = provider.id
      checkbox.checked = selected.has(provider.id)
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selected.add(provider.id)
        else selected.delete(provider.id)
        confirm.disabled = !selected.size
      })
      label.append(checkbox, providerLogo(provider), provider.name)
      list.append(label)
    }
    if (!candidates.length) list.textContent = '没有匹配的已打开平台'
    const confirm = document.createElement('button')
    confirm.type = 'button'
    confirm.textContent = '确定'
    confirm.disabled = !selected.size
    confirm.addEventListener('click', apply)
    menu.append(list, confirm)
    menu.style.top = input.offsetTop + input.offsetHeight + 4 + 'px'
    menu.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }

  function keydown(event) {
    if (menu.hidden || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      input.focus()
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!selected.size) {
        const first = menu.querySelector('input')
        if (first) selected.add(first.value)
      }
      apply()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const choices = [...menu.querySelectorAll('input')]
      const index = choices.indexOf(document.activeElement)
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
      choices[next]?.focus()
    }
  }

  input.addEventListener('compositionstart', () => { composing = true; close() })
  input.addEventListener('compositionend', () => { composing = false; update() })
  input.addEventListener('input', update)
  input.addEventListener('click', update)
  input.addEventListener('keyup', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) update() })
  input.addEventListener('keydown', keydown)
  menu.addEventListener('keydown', keydown)
  document.addEventListener('pointerdown', event => { if (event.target !== input && !menu.contains(event.target)) close() })
  return { close }
}
