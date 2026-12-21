// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { i18n } from '@/i18n'
import { projectAccessKey, type ProjectAccess } from '@/api/projects'
import ProjectContactSelect from '@/views/Projects/components/ProjectContactSelect.vue'

async function render(contacts: { id: number; name: string }[], createContact?: ProjectAccess['createContact']) {
  i18n.global.locale.value = 'zh-CN'
  const host = document.createElement('div')
  document.body.append(host)
  const changed = vi.fn(), selected = vi.fn()
  const app = createApp(ProjectContactSelect, { modelValue: '', onSelected: selected, 'onUpdate:modelValue': changed })
  app.use(i18n)
  app.provide(projectAccessKey, { listContacts: async () => contacts, createContact } as ProjectAccess)
  app.mount(host)
  await Promise.resolve(); await nextTick()
  host.querySelector('button')!.click()
  await nextTick()
  return { host, changed, selected, cleanup() { app.unmount(); host.remove() } }
}

it('仅选择已有联系人或无，不提供手工输入', async () => {
  const view = await render([{ id: 1, name: '小北' }, { id: 2, name: '小北' }, { id: 3, name: '小南' }])
  try {
    expect(view.host.querySelector('input')).toBeNull()
    const options = [...document.querySelectorAll<HTMLButtonElement>('.select-popup-host .popup-menu-item')]
    expect(options.map(option => option.textContent?.trim())).toEqual(['无', '小北 · #1', '小北 · #2', '小南'])
    options[2]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(view.selected).toHaveBeenCalledWith(2, '小北')
    expect(view.changed).toHaveBeenCalledWith('小北')
  } finally { view.cleanup() }
})

it('从分隔的操作打开新建联系人弹窗，保存后选中联系人', async () => {
  const createContact = vi.fn().mockResolvedValue({ id: 4, name: '小北' })
  const view = await render([], createContact)
  try {
    const separator = document.querySelector('.select-popup-host [role="separator"]')
    const create = separator?.nextElementSibling as HTMLButtonElement
    expect(create.textContent?.trim()).toBe('新建联系人')
    create.click()
    await nextTick()
    const dialog = document.querySelector('[role="dialog"]')!
    const name = dialog.querySelector('input')!
    name.value = ' 小北 '
    name.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    dialog.querySelector('form')!.requestSubmit()
    await vi.waitFor(() => expect(view.changed).toHaveBeenCalledWith('小北'))
    expect(createContact).toHaveBeenCalledOnce()
    expect(createContact).toHaveBeenCalledWith({ name: '小北', email: null, phone: null, address: null, notes: '' })
  } finally { view.cleanup() }
})

it('联系人为空时仍保留无选项', async () => {
  const view = await render([])
  try {
    const options = [...document.querySelectorAll<HTMLButtonElement>('.select-popup-host .popup-menu-item')]
    expect(options.map(option => option.textContent?.trim())).toEqual(['无'])
    options[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(view.changed).toHaveBeenCalledWith('')
  } finally { view.cleanup() }
})
