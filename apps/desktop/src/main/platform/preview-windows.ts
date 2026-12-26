import { randomUUID } from 'node:crypto'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { resolveRelativeReferences } from '@gugu/core/files/relative-references'
import { isImageExt, isSvgMime, isPreviewable } from '@gugu/desktop-contracts/file-preview'
import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import { desktopPreviewBounds } from './preview-window-bounds.js'
import { previewWindowChannels as channels, type DesktopPreviewFile, type DesktopPreviewMetadata, type DesktopPreviewRequest, type DesktopPreviewWindowFile } from '@gugu/desktop-contracts'
import { DesktopError, desktopReply } from '../core-host.js'
import { createMainWindowSizeStore, desktopWindowMaterial, presentDesktopSecondaryWindow, secureWindow, trustedCaller, windowOptions } from './windows.js'

export function registerPreviewWindows(options: {
  ipc?: Pick<typeof ipcMain, 'handle'>
  mainWindow: () => BrowserWindow | undefined
  openExternalLink?: Parameters<typeof secureWindow>[1]
  trackWindow?: (window: BrowserWindow) => void
  uiUrl: string
  preload: string
  dataDirectory?: string
  trustsChatPanel?: (event: IpcMainInvokeEvent) => boolean
  trustsProject: (event: IpcMainInvokeEvent, channel: string, argument: unknown) => Promise<boolean>
  reference: (request: unknown) => Promise<unknown>
  listDirectory?: (directoryId: DesktopPreviewFile['workspaceFile']['directoryId'], path: string) =>
    Promise<readonly { name: string; relativePath: string; kind: 'file' | 'directory'; mimeType: string | null; size: number }[]>
  resolveLibraryPath?: (path: string) => Promise<{ preview: DesktopPreviewFile } | { error: string }>
  readAttachment?: (id: string) => Promise<{ displayName: string; ext: string; mime: string; data: Uint8Array }>
  reveal: (target: DesktopPreviewFile['workspaceFile']) => Promise<unknown>
}) {
  const ipc = options.ipc ?? ipcMain
  const sizeStore = options.dataDirectory ? createMainWindowSizeStore(options.dataDirectory, 'preview-window-size.json') : undefined
  let lastSize = sizeStore?.read()
  let sizeSaveTimer: ReturnType<typeof setTimeout> | undefined
  function saveSize() {
    if (!sizeSaveTimer) return
    clearTimeout(sizeSaveTimer)
    sizeSaveTimer = undefined
    try { if (lastSize) sizeStore?.save(lastSize) }
    catch { console.warn('无法保存文件预览窗口尺寸') }
  }

  const url = new URL(options.uiUrl)
  url.searchParams.set('filePreview', '1')
  url.hash = 'preview-boot'
  type PreviewEntry = {
    window: BrowserWindow
    ready: Promise<DesktopPreviewWindowFile>
    gallery?: (index: number) => Promise<DesktopPreviewWindowFile>
    file?: DesktopPreviewWindowFile
    reveal?: () => Promise<unknown>
  }
  const windows = new Map<string, PreviewEntry>()
  const externalContent = new Map<string, (range: string | null) => Promise<Response>>()
  const find = (event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>) =>
    [...windows.values()].find(({ window }) => trustedCaller(event, [window], url.href))
  const readState = (window: BrowserWindow) => ({
    fullscreen: window.isFullScreen(), pinned: window.isAlwaysOnTop(),
  })

  async function open(file: DesktopPreviewFile | undefined) {
    const target = file?.workspaceFile
    const command = { action: 'reference', directoryId: target?.directoryId, path: target?.relativePath }
    if (!file || !target || typeof target.directoryId !== 'string' || typeof target.relativePath !== 'string'
      || typeof file.displayName !== 'string' || typeof file.ext !== 'string'
      || (file.mimeType != null && typeof file.mimeType !== 'string')
      || (file.sizeBytes !== undefined && (typeof file.sizeBytes !== 'number' || !Number.isFinite(file.sizeBytes)))
      || (target.identity !== undefined && typeof target.identity !== 'string'))
      throw new DesktopError('invalid_request', '预览文件无效')
    const key = workspaceKey(target)
    const existing = [...windows].find(([windowKey, entry]) =>
      !entry.gallery && (entry.file && 'workspaceFile' in entry.file ? workspaceKey(entry.file.workspaceFile) === key : windowKey === key))
    if (existing && focusExisting(existing[0])) return null
    return openWindow(windows.has(key) ? randomUUID() : key, file, async () => {
      await options.reference(command)
      return file
    }, () => options.reveal(target))
  }

  function workspaceKey(target: DesktopPreviewFile['workspaceFile']) {
    return JSON.stringify([target.directoryId, target.relativePath, target.identity ?? null])
  }

  function focusExisting(key: string) {
    const existing = windows.get(key)?.window
    if (!existing || existing.isDestroyed()) return false
    if (existing.isMinimized()) existing.restore()
    if (existing.isVisible()) existing.focus()
    return true
  }

  async function openWindow(key: string, metadata: Pick<DesktopPreviewMetadata, 'ext' | 'mimeType'>,
    prepare: (window: BrowserWindow) => Promise<DesktopPreviewWindowFile>, reveal?: () => Promise<unknown>, onClose?: () => void) {
    if (focusExisting(key)) return null
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const window = new BrowserWindow({
      ...desktopWindowMaterial(),
      ...desktopPreviewBounds(metadata, area, lastSize),
      title: '咕咕 · 文件预览',
      frame: process.platform === 'win32',
      ...(process.platform === 'win32' ? { titleBarStyle: 'hidden' as const, roundedCorners: true } : {}),
      show: false,
      webPreferences: windowOptions(options.preload).webPreferences,
    })
    options.trackWindow?.(window)
    secureWindow(window, options.openExternalLink)
    const publishState = () => {
      if (!window.isDestroyed()) window.webContents.send(channels.stateChanged, readState(window))
    }
    if (sizeStore) {
      window.on('resize', () => {
        if (window.isFullScreen() || window.isMaximized() || window.isMinimized()) return
        const { width, height } = window.getNormalBounds()
        lastSize = { width, height }
        clearTimeout(sizeSaveTimer)
        sizeSaveTimer = setTimeout(saveSize, 150)
      })
      window.on('close', saveSize)
    }
    window.on('enter-full-screen', publishState)
    window.on('leave-full-screen', publishState)
    window.on('always-on-top-changed', publishState)
    // 内容准备与窗口启动并行，授权完成前不开放文件和关联操作。
    const ready = Promise.resolve().then(() => prepare(window))
    const entry: PreviewEntry = { window, ready, reveal }
    void ready.then(file => { entry.file = file }, () => { /* 错误由预览窗口的读取 IPC 显示。 */ })
    windows.set(key, entry)
    window.once('closed', () => { windows.delete(key); onClose?.() })
    try {
      await presentDesktopSecondaryWindow(window, url.href)
    } catch (error) {
      if (window.isDestroyed()) return null
      window.destroy()
      throw error
    }
    return null
  }

  async function openExternal(file: DesktopPreviewMetadata, content: (range: string | null) => Promise<Response>,
    reveal?: () => Promise<void>, key?: string) {
    if (key && focusExisting(key)) return
    const token = randomUUID()
    externalContent.set(token, content)
    try {
      await openWindow(key ?? token, file, async () => ({
        ...file, contentUrl: `gugu-desktop://app/__local-files/preview/${token}`, ...(!reveal ? { canReveal: false } : {}),
      }), reveal, () => externalContent.delete(token))
    } catch (error) {
      externalContent.delete(token)
      throw error
    }
  }

  async function resolvePreviewReferences(source: DesktopPreviewFile['workspaceFile'], paths: string[]) {
    const list = options.listDirectory
    if (!list) throw new DesktopError('invalid_request', '无法解析预览链接')
    const { directoryId, relativePath, identity } = source
    await options.reference({ action: 'reference', directoryId, path: relativePath, identity })
    const entriesByPath = new Map<string, ReturnType<typeof list>>()
    const lookup = async (parts: readonly string[], name: string, kind: 'file' | 'directory') => {
      const path = parts.join('/')
      let entries = entriesByPath.get(path)
      if (!entries) {
        entries = list(directoryId, path)
        entriesByPath.set(path, entries)
      }
      return (await entries).find(entry => entry.kind === kind && entry.name === name) ?? null
    }
    return resolveRelativeReferences(relativePath.split('/').slice(0, -1), paths, {
      fileAt: (parts, name) => lookup(parts, name, 'file'),
      folderAt: (parts, name) => lookup(parts, name, 'directory'),
    })
  }

  ipc.handle(channels.resolveImages, (event, paths: unknown) => {
    const file = find(event)?.file
    const source = file && 'workspaceFile' in file && /^(md|markdown|html?)$/i.test(file.ext) ? file.workspaceFile : undefined
    return desktopReply(!!source, async () => {
      if (!source || !Array.isArray(paths) || paths.length > 128 ||
        !paths.every(path => typeof path === 'string' && path.length <= 2048))
        throw new DesktopError('invalid_request', '预览图片链接无效')
      const resolved = await resolvePreviewReferences(source, paths)
      return resolved.flatMap(({ path, file }) => file?.mimeType?.startsWith('image/')
        ? [{ path, name: file.name, relativePath: file.relativePath }] : [])
    })
  })

  ipc.handle(channels.open, (event, file: DesktopPreviewRequest | undefined) => {
    const main = options.mainWindow()
    const mainTrusted = !!main && trustedCaller(event, [main], options.uiUrl)
    const chatTrusted = options.trustsChatPanel?.(event) === true
    if (file && typeof file === 'object' && 'gallery' in file) return desktopReply(mainTrusted || chatTrusted, async () => {
      const { gallery, index } = file
      if (!Array.isArray(gallery)) throw new DesktopError('invalid_request', '图片列表无效')
      const key = randomUUID()
      let token: string | undefined
      return openWindow(key, { ext: 'png' }, async window => {
        const entry = windows.get(key)!
        entry.gallery = async position => {
          const item = gallery[position]
          if (!Number.isInteger(position) || !item || typeof item !== 'object')
            throw new DesktopError('invalid_request', '图片序号无效')
          const metadata = { galleryIndex: position, gallerySize: gallery.length }
          if ('attachmentId' in item && options.readAttachment && typeof item.attachmentId === 'string'
            && /^[0-9a-f]{32}$/u.test(item.attachmentId)) {
            const { displayName, ext, mime, data } = await options.readAttachment(item.attachmentId)
            if (!isImageExt(ext) && !isSvgMime(mime)) throw new DesktopError('unsupported', '附件不是图片')
            if (token) externalContent.delete(token)
            token = randomUUID()
            if (!window.isDestroyed()) externalContent.set(token, async range => attachmentContent(data, mime, range))
            entry.reveal = undefined
            return { ...metadata, displayName, ext, mimeType: mime, sizeBytes: data.byteLength, canReveal: false,
              contentUrl: `gugu-desktop://app/__local-files/preview/${token}` }
          }
          if ('libraryPath' in item && options.resolveLibraryPath && typeof item.libraryPath === 'string'
            && /^\/(?:personal|project|workspace)\//u.test(item.libraryPath)) {
            const result = await options.resolveLibraryPath(item.libraryPath)
            if ('error' in result) throw new DesktopError('not_found', result.error)
            const image = result.preview
            if (!isImageExt(image.ext) && !isSvgMime(image.mimeType)) throw new DesktopError('unsupported', '文件不是图片')
            const target = image.workspaceFile
            await options.reference({ action: 'reference', directoryId: target.directoryId, path: target.relativePath, identity: target.identity })
            if (token) externalContent.delete(token)
            entry.reveal = () => options.reveal(target)
            return { ...image, ...metadata }
          }
          throw new DesktopError('invalid_request', '图片来源无效')
        }
        return entry.gallery(index)
      }, undefined, () => { if (token) externalContent.delete(token) })
    })
    if (file && typeof file === 'object' && 'relativeHref' in file) {
      const sourceFile = find(event)?.file
      const source = sourceFile && 'workspaceFile' in sourceFile && /^(md|markdown)$/i.test(sourceFile.ext)
        ? sourceFile.workspaceFile : undefined
      return desktopReply(!!source, async () => {
        if (!source || typeof file.relativeHref !== 'string' || file.relativeHref.length > 2048)
          throw new DesktopError('invalid_request', '预览链接无效')
        const { directoryId } = source
        const [resolved] = await resolvePreviewReferences(source, [file.relativeHref])
        const linked = resolved?.file
        if (!linked) throw new DesktopError('not_found', '找不到链接指向的文件')
        const ext = linked.name.includes('.') ? linked.name.split('.').at(-1)! : ''
        if (!isPreviewable(ext, linked.mimeType)) throw new DesktopError('unsupported', '链接指向的文件不支持预览')
        return open({
          workspaceFile: { directoryId, relativePath: linked.relativePath },
          displayName: linked.name, ext,
          mimeType: linked.mimeType, sizeBytes: linked.size,
        })
      })
    }
    if (file && typeof file === 'object' && 'attachmentId' in file) return desktopReply(mainTrusted || chatTrusted, async () => {
      if (!options.readAttachment || typeof file.attachmentId !== 'string' || !/^[0-9a-f]{32}$/u.test(file.attachmentId))
        throw new DesktopError('invalid_request', '预览附件无效')
      const key = `attachment:${file.attachmentId}`
      if (focusExisting(key)) return null
      const readAttachment = options.readAttachment
      const token = randomUUID()
      await openWindow(key, { ext: '' }, async window => {
        const { displayName, ext, mime, data } = await readAttachment(file.attachmentId)
        if (!window.isDestroyed()) externalContent.set(token, async range => attachmentContent(data, mime, range))
        return { displayName, ext, mimeType: mime, sizeBytes: data.byteLength, canReveal: false,
          contentUrl: `gugu-desktop://app/__local-files/preview/${token}` }
      }, undefined, () => externalContent.delete(token))
      return null
    })
    if (file && typeof file === 'object' && 'libraryPath' in file) return desktopReply(mainTrusted || chatTrusted, async () => {
      if (!options.resolveLibraryPath || typeof file.libraryPath !== 'string'
        || !/^\/(?:personal|project|workspace)\//u.test(file.libraryPath))
        throw new DesktopError('invalid_request', '文件库路径无效')
      const result = await options.resolveLibraryPath(file.libraryPath)
      if ('error' in result) throw new DesktopError('not_found', result.error)
      return open(result.preview)
    })
    const target = file?.workspaceFile
    const command = { action: 'reference', directoryId: target?.directoryId, path: target?.relativePath }
    return desktopReply(mainTrusted || chatTrusted || options.trustsProject(event, DESKTOP_CHANNELS.files, command), () => open(file))
  })

  async function imageSiblings(file: DesktopPreviewWindowFile): Promise<DesktopPreviewFile[]> {
    if (!options.listDirectory || !('workspaceFile' in file) ||
      !(isImageExt(file.ext) || isSvgMime(file.mimeType))) return []
    const { directoryId, relativePath, identity } = file.workspaceFile
    const parent = relativePath.split('/').slice(0, -1).join('/')
    await options.reference({ action: 'reference', directoryId, path: relativePath, identity })
    const entries = await options.listDirectory(directoryId, parent)
    return entries.flatMap(entry => {
      const ext = entry.name.includes('.') ? entry.name.split('.').at(-1)! : ''
      if (entry.kind !== 'file' || entry.relativePath.split('/').slice(0, -1).join('/') !== parent
        || !(isImageExt(ext) || isSvgMime(entry.mimeType))) return []
      if (entry.relativePath === relativePath) return [file]
      return [{
        workspaceFile: { directoryId, relativePath: entry.relativePath },
        displayName: entry.name, ext, mimeType: entry.mimeType, sizeBytes: entry.size,
      }]
    }).sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }))
  }

  ipc.handle(channels.siblings, event => {
    const entry = find(event)
    return desktopReply(!!entry, async () => entry!.gallery ? [] : imageSiblings(entry!.file ?? await entry!.ready))
  })
  ipc.handle(channels.read, (event, relativePath: unknown) => {
    const entry = find(event)
    return desktopReply(!!entry, async () => {
      const current = entry!.file ?? await entry!.ready
      if (relativePath === undefined) return current
      if (entry?.gallery) {
        if (typeof relativePath !== 'number') throw new DesktopError('invalid_request', '图片序号无效')
        const next = await entry.gallery(relativePath)
        entry.file = next
        return next
      }
      if (typeof relativePath !== 'string') throw new DesktopError('invalid_request', '预览文件无效')
      const next = (await imageSiblings(current)).find(file => file.workspaceFile.relativePath === relativePath)
      if (!next) throw new DesktopError('not_found', '找不到同目录中的图片')
      const target = next.workspaceFile
      await options.reference({ action: 'reference', directoryId: target.directoryId, path: target.relativePath, identity: target.identity })
      entry!.file = next
      entry!.reveal = () => options.reveal(target)
      return next
    })
  })
  ipc.handle(channels.state, (event, action: unknown, enabled: unknown) => {
    const entry = find(event)
    return desktopReply(!!entry, async () => {
      const window = entry!.window
      if (action === 'read' && enabled === undefined) return readState(window)
      if (typeof enabled !== 'boolean') throw new DesktopError('invalid_request', '预览窗口操作无效')
      if (action === 'fullscreen') window.setFullScreen(enabled)
      else if (action === 'pin') window.setAlwaysOnTop(enabled)
      else throw new DesktopError('invalid_request', '预览窗口操作无效')
      return readState(window)
    })
  })
  ipc.handle(channels.close, event => {
    const entry = find(event)
    return desktopReply(!!entry, async () => {
      if (entry) setImmediate(() => { if (!entry.window.isDestroyed()) entry.window.close() })
      return null
    })
  })
  ipc.handle(channels.reveal, event => {
    const entry = find(event)
    return desktopReply(!!entry?.file && !!entry.reveal, async () => { await entry?.reveal?.(); return null })
  })

  return {
    open,
    openExternal,
    content(token: string, range: string | null) {
      return externalContent.get(token)?.(range) ?? Promise.resolve(new Response(null, { status: 404 }))
    },
    trustsSelection(event: Parameters<typeof find>[0]) {
      return Boolean(find(event)?.file)
    },
    trusts(event: IpcMainInvokeEvent, channel: string, argument: unknown) {
      if (channel !== DESKTOP_CHANNELS.files || !argument || typeof argument !== 'object') return false
      const file = find(event)?.file
      const target = file && 'workspaceFile' in file ? file.workspaceFile : undefined
      if (!target) return false
      const command = argument as Record<string, unknown>
      return command.directoryId === target.directoryId && command.path === target.relativePath
        && (command.action === 'download' || command.action === 'open' || command.action === 'upload' || command.action === 'reference')
    },
  }
}

/** 附件正文已在宿主校验并限长，独立窗口只通过短期内容令牌读取。 */
function attachmentContent(data: Uint8Array, mime: string, range: string | null) {
  const size = data.byteLength
  const headers = new Headers({
    'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Accept-Ranges': 'bytes',
  })
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/u.exec(range)
    const start = match ? Number(match[1]) : NaN
    const end = match?.[2] ? Math.min(size - 1, Number(match[2])) : size - 1
    if (!Number.isSafeInteger(start) || start < 0 || start > end)
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
    headers.set('Content-Length', String(end - start + 1))
    return new Response(new Uint8Array(data.subarray(start, end + 1)), { status: 206, headers })
  }
  headers.set('Content-Length', String(size))
  return new Response(new Uint8Array(data), { headers })
}
