// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shouldOpenFileInSystem } from '@gugu/desktop-contracts/file-preview'
import { createPinia, setActivePinia } from 'pinia'
import { isFloatingPreviewable, isPreviewable, isTextExt, isTextFallbackCandidate, isCsvExt, normalizeTextBlob } from '@/stores/preview'
import { isPreviewAffectedByFileEvent, isPreviewReloadRequested, usePreviewStore } from '@/stores/preview'

describe('文件预览类型判断', () => {
  it('桌面默认预览只接受浮动窗口可直接打开的格式', () => {
    for (const ext of ['png', 'md', 'mp4', 'docx']) expect(isFloatingPreviewable(ext), ext).toBe(true)
    expect(isFloatingPreviewable('pdf', 'application/pdf')).toBe(false)
    expect(isFloatingPreviewable('zip', 'application/zip')).toBe(false)
    expect(isFloatingPreviewable('custom', 'application/octet-stream')).toBe(false)
    expect(isFloatingPreviewable('custom', 'text/plain')).toBe(true)
  })

  it('有迷你播放器的界面直接播放音乐，其他类型遵循系统打开偏好', () => {
    const options = { audioPlayerAvailable: true }
    expect(shouldOpenFileInSystem('preview', 'mp3', 'audio/mpeg', options)).toBe(false)
    expect(shouldOpenFileInSystem('system', 'mp3', 'audio/mpeg', options)).toBe(false)
    expect(shouldOpenFileInSystem('system', 'yml', 'text/yaml', options)).toBe(true)
    expect(shouldOpenFileInSystem('preview', 'mp3', 'audio/mpeg')).toBe(true)
    expect(shouldOpenFileInSystem('preview', 'zip', null, options)).toBe(true)
  })

  it('预览优先仅覆盖白名单浮动预览，未知扩展名与抽屉预览交给系统', () => {
    expect(shouldOpenFileInSystem('preview', 'pdf', 'application/pdf')).toBe(true)
    expect(shouldOpenFileInSystem('preview', 'clip', 'application/octet-stream')).toBe(true)
    expect(shouldOpenFileInSystem('preview', 'psd', null)).toBe(true)
    expect(shouldOpenFileInSystem('preview', 'custom', 'application/octet-stream')).toBe(true)
    expect(shouldOpenFileInSystem('system', 'custom', 'application/octet-stream')).toBe(true)
  })

  it('图片、视频、Office、文本与常见压缩包保持预期打开分流', () => {
    const options = { audioPlayerAvailable: true }
    for (const ext of ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'mp4', 'webm', 'mov', 'm4v', 'ogv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'json', 'csv']) {
      expect(isPreviewable(ext, 'application/octet-stream'), ext).toBe(true)
      expect(shouldOpenFileInSystem('preview', ext, 'application/octet-stream', options), ext).toBe(false)
    }
    for (const ext of ['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'clip']) {
      expect(isPreviewable(ext, 'application/octet-stream'), ext).toBe(false)
      expect(shouldOpenFileInSystem('preview', ext, 'application/octet-stream', options), ext).toBe(true)
    }
  })

  it('允许未知扩展名通过文本 MIME 预览和编辑', () => {
    expect(isTextExt('custom', 'text/plain')).toBe(true)
    expect(isPreviewable('custom', 'text/plain')).toBe(true)
  })

  it('未知格式默认不视为可预览，仅显式预览时仍保留文本内容探测候选', () => {
    expect(isTextExt('custom', 'application/octet-stream')).toBe(false)
    expect(isPreviewable('custom', 'application/octet-stream')).toBe(false)
    expect(isTextFallbackCandidate('custom', 'application/octet-stream')).toBe(true)
  })

  it.each(['yml', 'yaml', 'mjs', 'cjs', 'mts', 'cts', 'jsx', 'tsx', 'VUE', 'example'])(
    '%s 即使没有文本 MIME 也直接进入代码预览', ext => {
      expect(isTextExt(ext, 'application/octet-stream')).toBe(true)
      expect(isFloatingPreviewable(ext, null)).toBe(true)
      expect(shouldOpenFileInSystem('preview', ext, 'application/octet-stream')).toBe(false)
      expect(isTextFallbackCandidate(ext, null)).toBe(false)
    },
  )

  it('字幕文件按扩展名作为文本预览，不受上传 MIME 影响', () => {
    expect(isTextExt('srt', 'application/octet-stream')).toBe(true)
    expect(isPreviewable('SRT', 'application/octet-stream')).toBe(true)
    for (const ext of ['lrc', 'ass', 'ssa', 'vtt', 'sub', 'sbv', 'smi', 'ttml', 'dfxp', 'cue', 'm3u8']) {
      expect(isTextExt(ext, 'application/octet-stream'), ext).toBe(true)
      expect(isPreviewable(ext, 'application/octet-stream'), ext).toBe(true)
    }
  })

  it('CSV 保持文本属性，同时可由 Office 表格预览单独分流', () => {
    expect(isTextExt('csv', 'application/octet-stream')).toBe(true)
    expect(isCsvExt('CSV')).toBe(true)
    expect(isCsvExt('txt')).toBe(false)
  })

  it('显式预览时未知扩展名可尝试内容探测，默认仍不视作可预览且二进制/媒体类型不兜底', () => {
    expect(isTextFallbackCandidate('custom', 'application/octet-stream')).toBe(true)
    expect(isPreviewable('custom', 'application/octet-stream')).toBe(false)
    expect(isTextFallbackCandidate('exe', null)).toBe(false)
    expect(isTextFallbackCandidate('blend', null)).toBe(false)
    expect(isTextFallbackCandidate('custom', 'video/x-custom')).toBe(false)
    expect(isTextFallbackCandidate('', null)).toBe(false)
  })

  it('文本内容探测接受 UTF-8、UTF-16 BOM，拒绝无效编码与二进制控制字符', async () => {
    expect(await normalizeTextBlob(new Blob(['歌词文本\n']))).not.toBeNull()
    expect(await normalizeTextBlob(new Blob([new Uint8Array([0xff, 0xfe, 0x61, 0x00])]))).not.toBeNull()
    const legacyText = await normalizeTextBlob(new Blob([new Uint8Array([0xb8, 0xe8, 0xb4, 0xca])]))
    expect(await legacyText?.text()).toBe('歌词')
    expect(await normalizeTextBlob(new Blob([new Uint8Array([0x00, 0x01, 0x02, 0xff])]))).toBeNull()
    expect(await normalizeTextBlob(new Blob([new Uint8Array([0xc3, 0x28])]))).toBeNull()
  })

  it('无扩展名文件默认按文本预览（.gitignore/.env 等点文件与裸文件名）', () => {
    expect(isTextExt('', null)).toBe(true)
    expect(isTextExt(null, null)).toBe(true)
    expect(isTextExt('', 'application/octet-stream')).toBe(true)
    expect(isPreviewable('', null)).toBe(true)
    expect(isPreviewable(null, null)).toBe(true)
  })

  it('无扩展名但带媒体 MIME 的附件仍走媒体分支，不落到文本', () => {
    expect(isTextExt(null, 'image/png')).toBe(false)
    expect(isTextExt('', 'image/svg+xml')).toBe(false)
    expect(isTextExt('', 'video/mp4')).toBe(false)
    expect(isTextExt('', 'audio/mpeg')).toBe(false)
    // 聊天图片附件维持原状：image/* 无 ext 依旧不可预览（此前就没有预览入口）
    expect(isPreviewable(null, 'image/png')).toBe(false)
  })

  it('已知二进制扩展名不因空 MIME 误判为文本', () => {
    expect(isTextExt('EXE', null)).toBe(false)
    expect(isTextExt('PDF', null)).toBe(false)
    expect(isPreviewable('PDF', null)).toBe(true)  // PDF 走白名单，但不是文本
    expect(isTextExt('PDF', null)).toBe(false)
  })
})

describe('预览窗口复用', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('强刷标记只在首次消费或计数变化时触发', () => {
    expect(isPreviewReloadRequested(1)).toBe(true)
    expect(isPreviewReloadRequested(1, 1)).toBe(false)
    expect(isPreviewReloadRequested(2, 1)).toBe(true)
    expect(isPreviewReloadRequested(0, 1)).toBe(true)
  })

  it('聊天附件再次打开时按暂存附件 ID 更新窗口并递增强制重载标记', () => {
    const store = usePreviewStore()
    store.open({ attach_id: 'attach-321', ext: 'TXT', displayName: '旧内容' })

    store.open({ attach_id: 'attach-321', ext: 'TXT', displayName: '最新内容' }, null, true)

    expect(store.windows).toHaveLength(1)
    expect(store.windows[0].file.displayName).toBe('最新内容')
    expect(store.windows[0].reloadToken).toBe(1)

    store.open({ attach_id: 'attach-321', ext: 'TXT', displayName: '再打开' }, null, true)
    expect(store.windows[0].reloadToken).toBe(2)

    // 普通入口只更新元数据，token 不变；watch 不应继续把历史强刷当成新请求。
    store.open({ attach_id: 'attach-321', ext: 'TXT', displayName: '普通更新' })
    expect(store.windows[0].file.displayName).toBe('普通更新')
    expect(store.windows[0].reloadToken).toBe(2)
  })

  it('普通入口复用窗口时不强制绕过缓存', () => {
    const store = usePreviewStore()
    store.open({ filePath: '/personal/文件.txt', ext: 'TXT', displayName: '旧名称' })

    store.open({ filePath: '/personal/文件.txt', ext: 'TXT', displayName: '新名称' })

    expect(store.windows).toHaveLength(1)
    expect(store.windows[0].file.displayName).toBe('新名称')
    expect(store.windows[0].reloadToken).toBe(0)
  })

  it('账号切换重置关闭所有文件窗口与抽屉', () => {
    const store = usePreviewStore()
    store.open({ filePath: '/personal/旧账号文件.png', ext: 'PNG', displayName: '旧账号文件' })
    store.open({ filePath: '/personal/旧账号文档.pdf', ext: 'PDF', displayName: '旧账号文档' })

    store.resetAccountState()

    expect(store.windows).toEqual([])
    expect(store.singleFile).toBeNull()
  })

  it('只有实时事件明确命中当前文件时才刷新预览', () => {
    const event = (overrides: Record<string, unknown> = {}) => ({
      protocol_version: 'live-event-v1' as const,
      event_id: 'evt-preview',
      type: 'resource.changed' as const,
      resource: 'files' as const,
      operation: 'update' as const,
      revision: 1,
      created_at: '2026-10-05T00:00:00Z',
      ...overrides,
    })

    const path = '/personal/笔记.md'
    expect(isPreviewAffectedByFileEvent(path, event({ entity_id: '/personal/另一篇.md' }))).toBe(false)
    expect(isPreviewAffectedByFileEvent(path, event({ entity_id: path }))).toBe(true)
    expect(isPreviewAffectedByFileEvent(path, event({ entity_ids: ['/personal/另一篇.md', path] }))).toBe(true)
    expect(isPreviewAffectedByFileEvent(path, event({ entity_id: path, payload: { kind: 'folder' } }))).toBe(false)
    expect(isPreviewAffectedByFileEvent(path, event({ operation: 'refresh' }))).toBe(false)
  })
})
