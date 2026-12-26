import { describe, expect, it, vi } from 'vitest'
import { desktopMenuLabel, windowsMenuIds } from '@gugu/desktop-contracts'
import { buildApplicationMenu, buildStatusMenu } from '../src/main/platform/application-menu.js'

vi.mock('electron', () => ({ app: { quit: vi.fn() }, BrowserWindow: class {}, dialog: {}, shell: {} }))
vi.mock('../src/main/platform/windows.js', () => ({ dispatchWindowEdit: vi.fn() }))

describe('桌面应用菜单本地化', () => {
  it.each([
    { locale: 'zh-CN', edit: '编辑', undo: '撤销', open: '打开咕咕' },
    { locale: 'en-US', edit: 'Edit', undo: 'Undo', open: 'Open Gugu' },
    { locale: 'ja-JP', edit: '編集', undo: '取り消す', open: 'Gugu を開く' },
  ])('两端使用 $locale，且编辑保持原生快捷键语义', ({ locale, edit, undo, open }) => {
    const options = { locale, canUpdate: true, checkForUpdates: vi.fn(), sendCommand: vi.fn() }
    const windows = buildApplicationMenu({ ...options, mac: false })
    const mac = buildApplicationMenu({ ...options, mac: true })
    expect(windows.map(item => ({ id: item.id, label: item.label }))).toEqual(windowsMenuIds.map(id => ({
      id: `menu-${id}`, label: desktopMenuLabel(locale, id),
    })))
    expect(windows.find(item => item.label === edit)?.submenu).toEqual(expect.arrayContaining([{ role: 'undo', label: undo }]))
    expect(mac.find(item => item.label === edit)?.submenu).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: undo, accelerator: 'Command+Z', click: expect.any(Function) }),
    ]))
    expect(buildStatusMenu(locale, true, vi.fn(), vi.fn())[0]?.label).toBe(open)
  })
})
