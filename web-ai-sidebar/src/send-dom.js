let sendEpoch = 0
export function cancelPendingSend() { sendEpoch++ }
function assertActive(epoch) {
  if (epoch !== sendEpoch) throw new Error('已取消提交，请检查网页中是否已有草稿或已发出的消息')
}

function visible(element) {
  const rect = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
}

export function currentText(input) {
  if ('value' in input) return input.value
  if (input.matches('[data-slate-editor="true"]')) {
    return [...input.children].map(block => [...block.querySelectorAll('[data-slate-string]')].map(node => node.textContent).join('')).join('\n')
  }
  const text = input.innerText
  const placeholder = input.getAttribute?.('data-placeholder') || input.getAttribute?.('aria-placeholder')
  return text.trim() === placeholder?.trim() ? '' : text
}

export function comparableText(text) {
  return text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n').map(line => line.trimEnd()).filter(line => line.trim()).join('\n').trim()
}

export function findInput(selectors) {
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
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const targetRanges = range && input.contains(range.startContainer) && input.contains(range.endContainer)
      ? [new StaticRange({ startContainer: range.startContainer, startOffset: range.startOffset, endContainer: range.endContainer, endOffset: range.endOffset })]
      : []
    input.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: question,
      targetRanges
    }))
  } else {
    document.execCommand('insertText', false, question)
  }
}

export function findSendButton(input, selectors) {
  const inputRect = input.getBoundingClientRect()
  const nearInput = element => {
    const rect = element.getBoundingClientRect()
    return Math.abs(rect.bottom - inputRect.bottom) < 220 || input.closest('form')?.contains(element)
  }
  const explicit = selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    .map(element => element.matches('button, [role="button"]') ? element : element.querySelector('button, [role="button"]') || element)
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

async function waitForSendButton(input, selectors, epoch) {
  for (let attempt = 0; attempt < 50; attempt++) {
    assertActive(epoch)
    const button = selectors.selectButton
      ? selectors.selectButton(input)
      : selectors.fallbackButton?.(input) || findSendButton(input, selectors.buttons)
    if (button) return button
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  return null
}

function waitForClear(input, epoch) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    let timer
    const observer = new MutationObserver(check)
    function finish(error) {
      clearInterval(timer)
      observer.disconnect()
      if (error) reject(error)
      else resolve()
    }
    function check() {
      if (epoch !== sendEpoch) {
        finish(new Error('已取消提交，请在网页中确认发送状态'))
        return
      }
      if (!input.isConnected || !currentText(input).trim()) {
        finish()
      } else if (Date.now() - started > 10000) {
        finish(new Error('已尝试提交，但无法确认网页是否发送；请在网页中检查'))
      }
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    timer = setInterval(check, 100)
    check()
  })
}

export function replaceDraft(input, text) {
  input.focus()
  if (!('value' in input)) {
    const range = document.createRange()
    range.selectNodeContents(input)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  }
  fillInput(input, text)
}

export async function sendQuestion(question, selectors) {
  const epoch = sendEpoch
  const input = findInput(selectors.inputs)
  if (!input) throw new Error('找不到网页输入框；请确认已登录')
  const expected = comparableText(question)
  const draft = comparableText(currentText(input))
  if (draft && draft !== expected) throw new Error('网页输入框已有其他草稿，请先处理后重试')
  if (!draft) fillInput(input, question)
  await new Promise(resolve => setTimeout(resolve, 150))
  if (comparableText(currentText(input)) !== expected) throw new Error('网页输入框未保留问题')
  const button = await waitForSendButton(input, selectors, epoch)
  assertActive(epoch)
  if (selectors.selectButton && (!button || selectors.selectButton(input) !== button)) {
    throw new Error('截图发送条件已变化，请检查 DeepSeek 中的问题和附件')
  }
  if (button) button.click()
  else if (selectors.enterFallback) {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }))
  } else throw new Error('已填入问题，但找不到发送按钮；请在网页中手动发送')
  await waitForClear(input, epoch)
}
