import { sendQuestion } from './send-dom.js'

export function sendToDoubao(question) {
  return sendQuestion(question, {
    inputs: ['textarea', '[contenteditable][role="textbox"]', '[contenteditable]:not([contenteditable="false"])'],
    buttons: ['button[aria-label*="发送"]', 'button[title*="发送"]', 'button[type="submit"]']
  })
}
