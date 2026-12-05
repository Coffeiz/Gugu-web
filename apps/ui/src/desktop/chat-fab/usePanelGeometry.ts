import { animateChatBounds } from '@/components/common/gugu-chat/window/animateChatBounds'
import { onMounted, onUnmounted } from 'vue'
import { chatPanelContentGutter as gutter } from '@gugu/desktop-contracts'
import { chatFabHost, type PanelBounds, type PanelGeometry } from './bridge'

export function usePanelGeometry(onSettled: () => void) {
  const style = document.documentElement.style
  let frame = 0
  let active: PanelGeometry | undefined
  let animation: Animation | null = null
  let unsubscribe: (() => void) | undefined

  function place(bounds: PanelBounds, origin: { x: number; y: number }) {
    style.setProperty('--native-chat-left', `${bounds.x - origin.x + gutter}px`)
    style.setProperty('--native-chat-top', `${bounds.y - origin.y + gutter}px`)
    style.setProperty('--native-chat-width', `${Math.max(0, bounds.width - gutter * 2)}px`)
    style.setProperty('--native-chat-height', `${Math.max(0, bounds.height - gutter * 2)}px`)
  }

  function clearGeometry() {
    for (const edge of ['left', 'top', 'width', 'height']) style.removeProperty(`--native-chat-${edge}`)
  }

  function receive(geometry: PanelGeometry) {
    cancelAnimationFrame(frame)
    const shell = document.querySelector<HTMLElement>('.chat-window--standalone')
    const interrupted = animation && shell?.getBoundingClientRect()
    const interruptedOrigin = { x: window.screenX, y: window.screenY }
    animation?.cancel()
    animation = null
    active = geometry
    if (!('duration' in geometry)) {
      const { target, frame: viewport } = geometry
      // Electron 改原生视口和 Chromium 更新屏幕坐标可能相差一帧。
      const deadline = performance.now() + 250
      const settle = (now: number) => {
        if (active !== geometry) return
        const origin = { x: window.screenX, y: window.screenY }
        const pending = Math.abs(origin.x - viewport.x) > 1 || Math.abs(origin.y - viewport.y) > 1
          || Math.abs(window.innerWidth - viewport.width) > 1 || Math.abs(window.innerHeight - viewport.height) > 1
        if (geometry.reframe && pending && now < deadline) {
          place(target, origin)
          frame = requestAnimationFrame(settle)
          return
        }
        if (target.x === viewport.x && target.y === viewport.y &&
          target.width === viewport.width && target.height === viewport.height) clearGeometry()
        else place(target, viewport)
        // 等最终尺寸经过布局和虚拟列表测量，再交还滚动锚点。
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (active === geometry) onSettled()
          })
        })
      }
      settle(performance.now())
      return
    }

    const { target, frame: viewport, duration } = geometry
    const received = performance.now()
    function start(now: number) {
      if (active !== geometry) return
      const origin = { x: window.screenX, y: window.screenY }
      if (now - received < 250 &&
        (Math.abs(window.innerWidth - viewport.width) > 1 || Math.abs(window.innerHeight - viewport.height) > 1 ||
          Math.abs(origin.x - viewport.x) > 1 || Math.abs(origin.y - viewport.y) > 1)) {
        frame = requestAnimationFrame(start)
        return
      }

      place(target, origin)
      const from = interrupted
        ? {
            left: interrupted.left + interruptedOrigin.x - origin.x,
            top: interrupted.top + interruptedOrigin.y - origin.y,
            width: interrupted.width,
            height: interrupted.height,
          }
        : {
            left: geometry.from.x - origin.x + gutter,
            top: geometry.from.y - origin.y + gutter,
            width: geometry.from.width - gutter * 2,
            height: geometry.from.height - gutter * 2,
          }
      if (shell) animation = animateChatBounds(shell, from, shell.getBoundingClientRect(), duration)
      const done = () => {
        if (active !== geometry) return
        animation = null
        chatFabHost?.panelGeometryDone(geometry.id)
      }
      if (animation) animation.onfinish = done
      else done()
    }
    frame = requestAnimationFrame(start)
  }

  onMounted(() => { unsubscribe = chatFabHost?.onPanelGeometry(receive) })
  onUnmounted(() => {
    unsubscribe?.()
    animation?.cancel()
    active = undefined
    cancelAnimationFrame(frame)
    clearGeometry()
  })
}
