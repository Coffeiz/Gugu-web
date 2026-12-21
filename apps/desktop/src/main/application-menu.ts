import { app, BrowserWindow, dialog, shell, type MenuItemConstructorOptions } from 'electron'
import { desktopMenuLabel, type ApplicationEditAction, type ApplicationMenuCommand } from '@gugu/desktop-contracts'
import { dispatchWindowEdit } from './windows.js'

type MenuOptions = {
  locale: string
  mac: boolean
  canUpdate: boolean
  checkForUpdates: () => Promise<void>
  sendCommand: (command: ApplicationMenuCommand) => void
}

const separator = { type: 'separator' } as const
const editItems: Array<{ action: ApplicationEditAction; accelerator: string }> = [
  { action: 'undo', accelerator: 'Command+Z' },
  { action: 'redo', accelerator: 'Command+Shift+Z' },
  { action: 'cut', accelerator: 'Command+X' },
  { action: 'copy', accelerator: 'Command+C' },
  { action: 'paste', accelerator: 'Command+V' },
  { action: 'selectAll', accelerator: 'Command+A' },
]

function editItem(item: typeof editItems[number], mac: boolean, locale: string): MenuItemConstructorOptions {
  const label = desktopMenuLabel(locale, item.action)
  if (!mac) return { role: item.action, label }
  return {
    label,
    accelerator: item.accelerator,
    click: (_item, window) => {
      if (window instanceof BrowserWindow) dispatchWindowEdit(window.webContents, item.action)
    },
  }
}

async function openHelp(url: string, locale: string) {
  try {
    await shell.openExternal(url)
  } catch {
    await dialog.showMessageBox({ type: 'error', message: desktopMenuLabel(locale, 'linkError') })
  }
}

export function buildApplicationMenu({ locale, mac, canUpdate, checkForUpdates, sendCommand }: MenuOptions): MenuItemConstructorOptions[] {
  const t = (key: Parameters<typeof desktopMenuLabel>[1]) => desktopMenuLabel(locale, key)
  function command(label: string, action: ApplicationMenuCommand, accelerator?: string): MenuItemConstructorOptions {
    return { label, accelerator, click: () => sendCommand(action) }
  }

  const update = { label: t('update'), enabled: canUpdate, click: checkForUpdates }
  const quit = { label: mac ? t('quitApp') : t('quit'), role: 'quit' } as const
  const editing = editItems.map(item => editItem(item, mac, locale))
  editing.splice(2, 0, separator)
  const edit = { id: 'menu-edit', label: t('edit'), submenu: editing }
  if (!mac) return [
    { id: 'menu-file', label: t('file'), submenu: [
      command(t('newProject'), 'new-project', 'Control+N'),
      command(t('newNote'), 'new-note', 'Control+Shift+N'), separator,
      command(t('settings'), 'settings', 'Control+,'), separator, quit,
    ] },
    edit,
    { id: 'menu-go', label: t('go'), submenu: [
      command(t('search'), 'search', 'Control+K'), separator,
      command(t('projects'), 'projects'), command(t('calendar'), 'calendar'),
      command(t('notes'), 'notes'), command(t('canvases'), 'canvases'), command(t('files'), 'files'),
    ] },
    { id: 'menu-window', label: t('window'), submenu: [
      { role: 'minimize', label: t('minimize') },
      { role: 'togglefullscreen', label: t('fullscreen') },
    ] },
    { id: 'menu-help', label: t('help'), submenu: [update] },
  ]
  return [
    {
      label: t('application'),
      submenu: [
        { role: 'about', label: t('about') }, update,
        command(t('settings'), 'settings', 'Command+,'), separator,
        { role: 'hide', label: t('hide') }, separator, quit,
      ],
    },
    {
      id: 'menu-file', label: t('file'),
      submenu: [
        command(t('newProject'), 'new-project', 'Command+N'),
        command(t('newNote'), 'new-note', 'Command+Shift+N'),
        separator, { role: 'close', label: t('close') },
      ],
    },
    edit,
    {
      id: 'menu-go', label: t('go'),
      submenu: [
        command(t('search'), 'search', 'Command+K'), separator,
        command(t('projects'), 'projects'), command(t('calendar'), 'calendar'),
        command(t('notes'), 'notes'), command(t('canvases'), 'canvases'), command(t('files'), 'files'),
      ],
    },
    {
      id: 'menu-window', label: t('window'),
      submenu: [
        { role: 'minimize', label: t('minimize') },
        { role: 'togglefullscreen', label: t('fullscreen') },
        separator, { role: 'front', label: t('front') }, separator, { role: 'window', label: t('window') },
      ],
    },
    {
      id: 'menu-help', label: t('help'), role: 'help',
      submenu: [
        {
          label: t('shortcuts'),
          click: () => dialog.showMessageBox({
            title: t('shortcuts'),
            message: t('shortcutTitle'),
            detail: [
              `${t('settings')} ⌘,　　${t('search')} ⌘K`,
              `${t('newProject')} ⌘N　　${t('newNote')} ⌘⇧N`,
              `${t('undo')} ⌘Z　　${t('redo')} ⌘⇧Z`,
              `${t('cut')} ⌘X　　${t('copy')} ⌘C　　${t('paste')} ⌘V　　${t('selectAll')} ⌘A`,
              t('selectionShortcuts'),
              `${t('close')} ⌘W　　${t('minimize')} ⌘M　　${t('hide')} ⌘H　　${t('quit')} ⌘Q`,
            ].join('\n'),
          }),
        },
        { label: t('docs'), click: () => openHelp('https://github.com/Coffeiz/gugu-workspace#readme', locale) },
        { label: t('feedback'), click: () => openHelp('https://github.com/Coffeiz/gugu-workspace/issues', locale) },
      ],
    },
  ]
}

export function buildStatusMenu(locale: string, mac: boolean, openWindow: () => void, newNote: () => void): MenuItemConstructorOptions[] {
  const t = (key: Parameters<typeof desktopMenuLabel>[1]) => desktopMenuLabel(locale, key)
  return [
    { label: t('open'), click: openWindow },
    ...(mac ? [{ label: t('quickNote'), click: newNote }, separator] : []),
    { label: t('quitApp'), click: () => app.quit() },
  ]
}
