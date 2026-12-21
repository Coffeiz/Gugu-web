import { trackFileGroup } from '@/interaction/runtime/fileGroupDrag'
import { onScopeDispose } from 'vue'
import { toPng } from 'html-to-image'
import { runtime } from '@/interaction/runtime'

/** 窗口内由 Runtime 跟手；鼠标越过视口时，把同一次拖动交给系统。 */
export function useDesktopFileDrag() {
  let stop: (() => void) | undefined
  function clearDragClickGuard() {
    window.removeEventListener('click', suppressDragClick, true)
    window.removeEventListener('pointerdown', clearDragClickGuard, true)
  }
  function suppressDragClick(event: MouseEvent) {
    // 键盘激活没有点击次数，也不属于这次指针手势。
    if (event.detail === 0) return
    clearDragClickGuard()
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  onScopeDispose(() => {
    stop?.()
    clearDragClickGuard()
  })

  return (event: PointerEvent, objectId: string, startNativeDrag: (preview?: string) => void) => {
    const target = event.currentTarget
    if (event.pointerType !== 'mouse' || event.button !== 0 || !event.isPrimary || !(target instanceof HTMLElement)) return
    const card = target
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable], .file-card-hover-actions')) return
    stop?.()
    const pointerId = event.pointerId
    let sessionId: string | undefined
    let preview: string | undefined
    let outside = false

    function handOff() {
      if (!outside || !sessionId || stop !== cleanup) return
      cleanup()
      runtime.cancel(sessionId, 'native-file-drag')
      // 截图未就绪时由主进程使用系统图标，避免等待期间松手而丢失拖动。
      startNativeDrag(preview)
    }

    function move(pointer: PointerEvent) {
      if (pointer.pointerId !== pointerId) return
      if (!(pointer.buttons & 1)) { cleanup(); return }
      outside = pointer.clientX < 0 || pointer.clientX >= window.innerWidth
        || pointer.clientY < 0 || pointer.clientY >= window.innerHeight
      if (outside && sessionId) queueMicrotask(handOff)
    }

    const finish = (pointer: PointerEvent) => { if (pointer.pointerId === pointerId) cleanup() }
    function activate(id: string, proxy: HTMLElement | undefined, rect: Pick<DOMRect, 'width' | 'height'>) {
      if (sessionId) return
      sessionId = id
      // 捕获指针后，松手仍可能在卡片上合成 click，甚至落到文件名按钮上。
      window.addEventListener('click', suppressDragClick, true)
      window.addEventListener('pointerdown', clearDragClickGuard, true)
      if (!card.hasPointerCapture(pointerId)) card.setPointerCapture(pointerId)
      const cardSelector = '.fc-card, .folder-card, .list-row'
      const visual = proxy?.matches(cardSelector) ? proxy : proxy?.querySelector<HTMLElement>(cardSelector)
      // 捕获阶段可能已收到越界坐标，Runtime 在同次移动稍后才激活。
      if (outside) queueMicrotask(handOff)
      void toPng(visual ?? card, {
        pixelRatio: 1,
        canvasWidth: Math.min(512, Math.ceil(rect.width)),
        canvasHeight: Math.min(512, Math.ceil(rect.height)),
        skipFonts: true,
        includeQueryParams: true,
        style: { transform: 'none', margin: '0', backdropFilter: 'none' },
      }).then(image => { preview = image }).catch(() => undefined)
    }

    const untrackGroup = trackFileGroup(objectId, (id, proxy) => activate(id, proxy, card.getBoundingClientRect()))
    const unsubscribe = runtime.subscribe(change => {
      if ((change.type !== 'move-visual-update' && change.type !== 'move-visual-end') || change.objectId !== objectId) return
      if (change.type === 'move-visual-update' && change.phase === 'active' && !sessionId)
        activate(change.sessionId, runtime.getVisualProxy(change.sessionId)?.element, change.rect)
      else if (change.type === 'move-visual-end' && change.sessionId === sessionId) cleanup()
    })

    function cleanup() {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', finish, true)
      window.removeEventListener('pointercancel', finish, true)
      window.removeEventListener('blur', cleanup)
      untrackGroup()
      unsubscribe()
      if (card.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId)
      if (stop === cleanup) stop = undefined
    }

    stop = cleanup
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', finish, true)
    window.addEventListener('pointercancel', finish, true)
    window.addEventListener('blur', cleanup)
  }
}
