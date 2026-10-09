import { sendQuestion } from './send-dom.js'

export function sendToDoubao(question) {
  return sendQuestion(question, {
    inputs: ['textarea', '[contenteditable][role="textbox"]', '[contenteditable]:not([contenteditable="false"])'],
    buttons: ['button[aria-label*="发送"]', 'button[title*="发送"]', 'button[type="submit"]'],
    fallbackButton(input) {
      const editor = input.getBoundingClientRect()
      return [...document.querySelectorAll('button, [role="button"]')]
        .filter(button => {
          const rect = button.getBoundingClientRect()
          const style = getComputedStyle(button)
          return !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
            style.display !== 'none' && style.visibility !== 'hidden' &&
            rect.width >= 24 && rect.width <= 80 && rect.height >= 24 && rect.height <= 80 &&
            rect.left >= editor.left + editor.width * 0.65 &&
            Math.abs(rect.bottom - editor.bottom) < 140
        })
        .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]
    }
  })
}
