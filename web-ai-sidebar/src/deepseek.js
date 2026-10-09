import { sendQuestion } from './send-dom.js'

export function sendToDeepseek(question) {
  return sendQuestion(question, {
    inputs: ['textarea#chat-input', 'textarea', '[contenteditable][role="textbox"]', '[contenteditable]:not([contenteditable="false"])'],
    buttons: ['button[aria-label*="发送"]', 'button[aria-label*="Send"]', 'button[type="submit"]'],
    enterFallback: true
  })
}
