import { effectScope } from 'vue'
import { expect, it, vi } from 'vitest'
import { runtime, bindRuntimeObjectPointer } from '@/interaction/runtime'
import { fileGroupVisual } from '@/interaction/runtime/fileGroupDrag'
import { useDesktopFileDrag } from '@/composables/files/useDesktopFileDrag'

vi.mock('html-to-image', () => ({ toPng: async () => 'data:image/png;base64,synthetic' }))

it.each(['file-item', 'folder-item'])('多选从 %s 起拖时，实际叠卡越界只交给系统一次', async type => {
  const scope = effectScope()
  const track = scope.run(useDesktopFileDrag)!
  const start = vi.fn()
  const dispose: Array<() => void> = []
  const pointer = { pointerType: 'mouse', pointerId: 8, isPrimary: true, bubbles: true, buttons: 1, clientY: 30 }
  const cards = ['file-item', 'folder-item'].map((kind, index) => {
    const id = type + index
    runtime.registerObjectType(kind, { defaultVisualMode: 'detach', groupVisual: fileGroupVisual() })
    const card = document.body.appendChild(document.createElement('div'))
    card.getBoundingClientRect = () => new DOMRect(0, index * 100, 100, 100)
    card.setPointerCapture = vi.fn()
    card.hasPointerCapture = () => false
    const generation = runtime.objects.register({ id, type: kind, surfaceId: 'files', element: card, abilities: ['move'], selected: true })
    card.addEventListener('pointerdown', event => track(event, id, start))
    const unbind = bindRuntimeObjectPointer(id, card)
    dispose.push(() => { unbind(); runtime.unregisterObjectWhenIdle(id, generation); card.remove() })
    return card
  })
  const card = cards[type === 'file-item' ? 0 : 1]!
  function move(clientX: number) {
    window.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX }))
  }
  try {
    card.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, clientX: 20 }))
    move(60)
    await vi.waitFor(() => expect(card.setPointerCapture).toHaveBeenCalledWith(8))
    expect(start).not.toHaveBeenCalled()
    move(window.innerWidth + 1)
    move(window.innerWidth + 2)
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
    expect(runtime.isControlled(type + '0')).toBe(false)
    expect(runtime.isControlled(type + '1')).toBe(false)
  } finally {
    window.dispatchEvent(new PointerEvent('pointercancel', pointer))
    scope.stop()
    dispose.forEach(cleanup => cleanup())
  }
})
