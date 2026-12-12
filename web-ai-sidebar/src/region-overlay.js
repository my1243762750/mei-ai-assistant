export function regionViewport() {
  const view = window.visualViewport
  return [innerWidth, innerHeight, scrollX, scrollY, devicePixelRatio,
    view?.scale ?? 1, view?.offsetLeft ?? 0, view?.offsetTop ?? 0]
}

export function selectRegion(id, url) {
  if (location.href !== url || document.hidden) return null
  globalThis.__meiCancelRegion?.()
  return new Promise(resolve => {
    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'closed' })
    const dialog = document.createElement('dialog')
    const bar = document.createElement('div')
    const hint = document.createElement('span')
    const cancel = document.createElement('button')
    const box = document.createElement('div')
    const shade = '#10192c66'
    const position = () => {
      const view = window.visualViewport
      return [innerWidth, innerHeight, scrollX, scrollY, devicePixelRatio,
        view?.scale ?? 1, view?.offsetLeft ?? 0, view?.offsetTop ?? 0]
    }
    let start, rectangle, pointer
    let finished = false

    Object.assign(host.style, { all: 'initial', position: 'fixed', inset: '0', zIndex: '2147483647' })
    Object.assign(dialog.style, {
      all: 'initial', position: 'fixed', inset: '0', width: '100vw', height: '100vh', overflow: 'hidden',
      maxWidth: 'none', maxHeight: 'none', margin: '0', padding: '0', border: '0',
      background: shade, cursor: 'crosshair', touchAction: 'none', userSelect: 'none'
    })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync('dialog::backdrop { background: transparent; }')
    shadow.adoptedStyleSheets = [sheet]
    dialog.setAttribute('aria-label', '在网页中框选截图')
    Object.assign(bar.style, {
      position: 'absolute', zIndex: '1', top: '16px', left: '50%', transform: 'translateX(-50%)',
      maxWidth: 'calc(100% - 24px)', boxSizing: 'border-box', display: 'flex', alignItems: 'center',
      gap: '12px', padding: '8px 10px 8px 14px', borderRadius: '10px', background: '#17243b',
      color: '#fff', font: '13px/1.45 system-ui, sans-serif', boxShadow: '0 4px 18px #0005', cursor: 'default'
    })
    hint.setAttribute('role', 'status')
    hint.textContent = '按住拖出选区，松开后预览'
    cancel.type = 'button'
    cancel.textContent = '取消'
    Object.assign(cancel.style, {
      flexShrink: '0', padding: '5px 9px', border: '1px solid #ffffff55', borderRadius: '6px',
      background: 'transparent', color: 'white', font: 'inherit', cursor: 'pointer'
    })
    Object.assign(box.style, {
      position: 'absolute', border: '2px solid #79a3ff', boxShadow: '0 0 0 200vmax ' + shade,
      boxSizing: 'border-box', pointerEvents: 'none', display: 'none'
    })
    const stop = expected => { if (!expected || expected === id) finish(null) }
    const view = window.visualViewport
    const timeout = setTimeout(() => finish(null), 120000)

    function finish(result) {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      if (globalThis.__meiCancelRegion === stop) delete globalThis.__meiCancelRegion
      document.removeEventListener('visibilitychange', checkVisibility)
      window.removeEventListener('resize', reset)
      window.removeEventListener('scroll', reset)
      view?.removeEventListener('resize', reset)
      view?.removeEventListener('scroll', reset)
      host.remove()
      if (!result) return resolve(null)
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(result)))
    }
    function checkVisibility() {
      if (document.hidden) finish(null)
    }
    function reset() {
      pointer = start = rectangle = null
      box.style.display = 'none'
      dialog.style.background = shade
    }
    function point(event) {
      return [Math.max(0, Math.min(innerWidth, event.clientX)), Math.max(0, Math.min(innerHeight, event.clientY))]
    }
    function draw(event) {
      const [x, y] = point(event)
      rectangle = { x: Math.min(x, start[0]), y: Math.min(y, start[1]), w: Math.abs(x - start[0]), h: Math.abs(y - start[1]) }
      Object.assign(box.style, {
        display: 'block', left: rectangle.x + 'px', top: rectangle.y + 'px',
        width: rectangle.w + 'px', height: rectangle.h + 'px'
      })
      dialog.style.background = 'transparent'
    }

    dialog.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || bar.contains(event.target)) return
      event.preventDefault()
      pointer = event.pointerId
      start = point(event)
      dialog.setPointerCapture(pointer)
      draw(event)
    })
    dialog.addEventListener('pointermove', event => { if (pointer === event.pointerId) draw(event) })
    dialog.addEventListener('pointerup', event => {
      if (pointer !== event.pointerId) return
      draw(event)
      if (rectangle.w < 12 || rectangle.h < 12) {
        reset()
        hint.textContent = '选区太小，请按住拖出一个矩形'
        return
      }
      finish({ rectangle, viewport: position() })
    })
    dialog.addEventListener('pointercancel', reset)
    dialog.addEventListener('contextmenu', event => event.preventDefault())
    dialog.addEventListener('wheel', event => event.preventDefault(), { passive: false })
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null) })
    cancel.addEventListener('click', () => finish(null))
    document.addEventListener('visibilitychange', checkVisibility)
    window.addEventListener('resize', reset)
    window.addEventListener('scroll', reset)
    view?.addEventListener('resize', reset)
    view?.addEventListener('scroll', reset)
    globalThis.__meiCancelRegion = stop
    bar.append(hint, cancel)
    dialog.append(box, bar)
    shadow.append(dialog)
    document.documentElement.append(host)
    try { dialog.showModal() }
    catch { finish(null) }
  })
}
