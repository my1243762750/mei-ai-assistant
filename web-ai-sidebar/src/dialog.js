export function closeOnBackdrop(dialog) {
  const outside = event => {
    const rect = dialog.getBoundingClientRect()
    return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
  }
  let startedOutside = false
  dialog.addEventListener('pointerdown', event => { startedOutside = outside(event) })
  dialog.addEventListener('click', event => {
    if (startedOutside && outside(event)) dialog.close()
    startedOutside = false
  })
}
