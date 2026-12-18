// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { i18n } from '@/i18n'
import AppToast from '@/components/common/feedback/AppToast.vue'
import { dismissAppToast } from '@/composables/core/useAppToast'

it('表单校验只提示首个错误，支持外部关联字段并保留提交拦截', async () => {
  const host = document.createElement('div')
  const scope = document.createElement('div')
  scope.innerHTML = '<input form="fixture" type="email" value="123@"><form id="fixture"><input type="number" min="2" value="1"><select required><option value=""></option><option value="x">示例</option></select><textarea required></textarea></form>'
  document.body.append(host, scope)
  const app = createApp(AppToast).use(i18n)
  app.mount(host)
  const form = scope.querySelector('form')!
  const submit = vi.fn((event: Event) => event.preventDefault())
  form.addEventListener('submit', submit)
  try {
    const fields = scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea')
    for (const [index, field] of fields.entries()) {
      form.requestSubmit()
      await nextTick()
      expect(submit).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(field)
      expect(document.querySelector('.app-toast--error')?.textContent).toContain(field.validationMessage)
      field.value = ['test@example.test', '2', 'x', '备注'][index]!
    }
    form.requestSubmit()
    expect(submit).toHaveBeenCalledOnce()
  } finally {
    dismissAppToast()
    app.unmount()
    scope.remove()
    host.remove()
  }
})
