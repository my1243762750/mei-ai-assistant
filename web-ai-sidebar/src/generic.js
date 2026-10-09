import { sendQuestion } from './send-dom.js'

export function sendGeneric(question, overrides = {}) {
  return sendQuestion(question, {
    inputs: [
      '#prompt-textarea',
      '[data-testid="composer-input"]',
      '[contenteditable="true"][role="textbox"]',
      '.ProseMirror[contenteditable="true"]',
      'textarea',
      '[contenteditable="true"]'
    ],
    buttons: [
      'button[data-testid="send-button"]',
      'button[data-testid*="send"]',
      'button[aria-label*="发送"]',
      'button[aria-label*="Send"]',
      'button[title*="发送"]',
      'button[title*="Send"]',
      'a[aria-label*="发送"]',
      'button[type="submit"]'
    ],
    ...overrides
  })
}
