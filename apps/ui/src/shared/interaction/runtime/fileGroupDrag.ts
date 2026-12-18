import { createGroupVisualAdapter, runtime, type VisualAdapter } from './index'

const listeners = new Map<string, (session: string, element: HTMLElement) => void>()

export function trackFileGroup(objectId: string, activate: (session: string, element: HTMLElement) => void) {
  listeners.set(objectId, activate)
  return () => { if (listeners.get(objectId) === activate) listeners.delete(objectId) }
}

// 成组拖动复用已有会话，直接更新已有代理，进入 active 后再接管指针。
export function fileGroupVisual(): VisualAdapter {
  const group = createGroupVisualAdapter(runtime)
  return {
    ...group,
    updateProxy(proxy, context) {
      group.updateProxy?.(proxy, context)
      const activate = listeners.get(context.objectId)
      if (activate && runtime.getSession(context.sessionId)?.state === 'active') {
        listeners.delete(context.objectId)
        activate(context.sessionId, proxy.element)
      }
    },
  }
}
