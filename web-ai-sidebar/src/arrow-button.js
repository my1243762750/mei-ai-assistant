import { sendGeneric } from './generic.js'

export function findArrowButton(input) {
      const editor = input.getBoundingClientRect()
      const candidate = [...document.querySelectorAll('button, [role="button"], svg')]
        .filter(element => {
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return style.display !== 'none' && style.visibility !== 'hidden' &&
            rect.width >= 20 && rect.width <= 80 && rect.height >= 20 && rect.height <= 80 &&
            rect.left >= editor.left + editor.width * 0.65 && rect.right <= editor.right + 120 &&
            Math.abs(rect.bottom - editor.bottom) < 140
        })
        .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]
      const control = candidate?.closest?.('button, [role="button"]') || candidate
      return control && !control.disabled && control.getAttribute('aria-disabled') !== 'true' && !String(control.className).includes('--disabled') ? control : null
}

export function sendViaArrowButton(question) {
  return sendGeneric(question, { fallbackButton: findArrowButton })
}
