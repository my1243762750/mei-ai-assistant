function visible(element) {
  const rect = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
}

function currentText(input) {
  if ('value' in input) return input.value
  if (input.matches('[data-slate-editor="true"]')) {
    return [...input.querySelectorAll('[data-slate-string]')].map(node => node.textContent).join('')
  }
  const text = input.innerText
  const placeholder = input.getAttribute?.('data-placeholder') || input.getAttribute?.('aria-placeholder')
  return text.trim() === placeholder?.trim() ? '' : text
}

function findInput(selectors) {
  const candidates = selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    .filter(element => !element.disabled && visible(element))
  candidates.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)
  return candidates[0]
}

function fillInput(input, question) {
  input.focus()
  if ('value' in input) {
    const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, question)
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: question }))
  } else if (input.matches('[data-slate-editor="true"]')) {
    input.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: question
    }))
  } else {
    document.execCommand('insertText', false, question)
  }
}

function findSendButton(input, selectors) {
  const inputRect = input.getBoundingClientRect()
  const nearInput = element => {
    const rect = element.getBoundingClientRect()
    return Math.abs(rect.bottom - inputRect.bottom) < 220 || input.closest('form')?.contains(element)
  }
  const explicit = selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    .filter(element => !element.disabled && element.getAttribute('aria-disabled') !== 'true' &&
      !String(element.className).includes('--disabled') && visible(element) && nearInput(element))
  if (explicit.length) {
    explicit.sort((a, b) => Math.abs(a.getBoundingClientRect().bottom - inputRect.bottom) - Math.abs(b.getBoundingClientRect().bottom - inputRect.bottom))
    return explicit[0]
  }

  const buttons = [...document.querySelectorAll('button, [role="button"]')]
    .filter(element => !element.disabled && element.getAttribute('aria-disabled') !== 'true' && visible(element) && nearInput(element))
  const named = buttons.filter(element => /发送|send|提交/i.test([
    element.getAttribute('aria-label'), element.getAttribute('title'), element.textContent
  ].join(' ')))
  if (named.length) {
    named.sort((a, b) => Math.abs(a.getBoundingClientRect().bottom - inputRect.bottom) - Math.abs(b.getBoundingClientRect().bottom - inputRect.bottom))
    return named[0]
  }
  return input.closest('form')?.querySelector('button[type="submit"]') || null
}

function waitForClear(input) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      if (!input.isConnected || !currentText(input).trim()) {
        clearInterval(timer)
        resolve()
      } else if (Date.now() - started > 2500) {
        clearInterval(timer)
        reject(new Error('已尝试提交，但无法确认网页是否发送；请在网页中检查'))
      }
    }, 100)
  })
}

export async function sendQuestion(question, selectors) {
  const input = findInput(selectors.inputs)
  if (!input) throw new Error('找不到网页输入框；请确认已登录')
  const draft = currentText(input).trim()
  if (draft && draft !== question) throw new Error('网页输入框已有其他草稿，请先处理后重试')
  if (!draft) fillInput(input, question)
  await new Promise(resolve => setTimeout(resolve, 150))
  if (currentText(input).trim() !== question) throw new Error('网页输入框未保留问题')
  const button = selectors.fallbackButton?.(input) || findSendButton(input, selectors.buttons)
  if (button) button.click()
  else if (selectors.enterFallback) {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }))
  } else throw new Error('已填入问题，但找不到发送按钮；请在网页中手动发送')
  await waitForClear(input)
}
