import { shallowRef } from 'vue'
import { i18n } from '@/i18n'

export type ConfirmTone = 'neutral' | 'warning' | 'danger'

export interface ConfirmDialogOptions {
  title: string
  message: string
  tone?: ConfirmTone
  confirmText?: string
  cancelText?: string
}

export interface ActiveConfirmDialog extends Required<ConfirmDialogOptions> {
  resolve: (value: boolean) => void
}

export function createConfirmDialogScope() {
  const active = shallowRef<ActiveConfirmDialog | null>(null)
  const queue: ActiveConfirmDialog[] = []
  let closing = false

  function showNext() {
    if (active.value || closing) return
    active.value = queue.shift() ?? null
  }

  function confirm(options: ConfirmDialogOptions): Promise<boolean> {
    return new Promise(resolve => {
      queue.push({
        title: options.title,
        message: options.message,
        tone: options.tone ?? 'neutral',
        confirmText: options.confirmText ?? i18n.global.t('common.actions.confirm'),
        cancelText: options.cancelText ?? i18n.global.t('common.actions.cancel'),
        resolve,
      })
      showNext()
    })
  }

  function settle(value: boolean) {
    const request = active.value
    if (!request) return
    active.value = null
    closing = true
    request.resolve(value)
    window.setTimeout(() => {
      closing = false
      showNext()
    }, 240)
  }

  function cancelAll() {
    for (const request of queue.splice(0)) request.resolve(false)
    settle(false)
  }

  return { active, settle, confirm, cancelAll }
}

const globalScope = createConfirmDialogScope()
export const confirmDialog = globalScope.confirm
export const useConfirmDialog = () => globalScope
