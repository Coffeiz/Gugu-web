import { getThumb, getCachedThumb, getThumbUrl, getCachedThumbUrl } from '@/composables/shared/useThumbCache'
import { API_BASE } from '../chatConstants'
import { pathFilesApi } from '@/services/api'
import { usePathFileAccess } from '@/services/pathFileAccess'

// IntersectionObserver 懒加载指令：进视口附近才取 card 尺寸缩略图。
// 值为 file_path → 文件库内容；为 attach_id → 暂存附件缩略图端点。
interface ThumbEl extends HTMLImageElement {
  _thumbObs?: IntersectionObserver | null
  _thumbKey?: string
  _thumbGeneration?: number
  _attachmentUrl?: string
}

function releaseAttachmentUrl(el: ThumbEl) {
  if (el._attachmentUrl) URL.revokeObjectURL(el._attachmentUrl)
  el._attachmentUrl = undefined
}

function bindLazyThumb(el: ThumbEl, id: string | undefined | null, options: {
  size: string
  readAttachment?: (id: string) => Promise<Blob>
  onUnavailable?: () => void
  eager: boolean
  sandboxUrl: (path: string) => string
}) {
  const { size, readAttachment, onUnavailable, eager, sandboxUrl } = options
  releaseAttachmentUrl(el)
  el._thumbObs?.disconnect()
  el._thumbObs = null
  const generation = (el._thumbGeneration ?? 0) + 1
  el._thumbGeneration = generation
  el._thumbKey = id == null || id === '' ? undefined : String(id)
  // DOM 节点会被虚拟列表复用；切换附件时先清掉旧图，避免旧 blob 在新附件加载前残留。
  el.removeAttribute('src')
  if (!id) return

  const isSandboxPath = typeof id === 'string' && id.startsWith('/')
  const isAttach = typeof id === 'string' && !isSandboxPath
  const key = isSandboxPath ? `path:${id}_${size}` : isAttach ? `att:${id}_${size}` : `${id}_${size}`
  const readLocal = isAttach ? readAttachment : undefined
  const cached = readLocal ? null : isAttach ? getCachedThumbUrl(key) : getCachedThumb(id, size)
  if (cached) { el.src = cached; return }
  const fetchThumb = () => isSandboxPath
    ? getThumbUrl(key, sandboxUrl(id))
    : isAttach ? getThumbUrl(key, `${API_BASE}/agent/attachment/${id}/thumb?size=${size}`)
      : getThumb(id, size)
  const current = () => el._thumbGeneration === generation && el._thumbKey === String(id)
  const load = () => {
    const unavailable = () => { if (current()) onUnavailable?.() }
    if (readLocal && typeof id === 'string') {
      void readLocal(id).then(blob => {
        if (!current()) return
        el._attachmentUrl = URL.createObjectURL(blob)
        el.src = el._attachmentUrl
      }).catch(unavailable)
    } else {
      void fetchThumb().then(url => {
        if (url && current()) el.src = url
        else if (!url) unavailable()
      }).catch(unavailable)
    }
  }
  if (eager) {
    load()
    return
  }
  const obs = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting || !current() || el._thumbObs !== obs) return
    obs.disconnect(); el._thumbObs = null
    load()
  }, { rootMargin: '200px' })
  obs.observe(el)
  el._thumbObs = obs
}

export function makeLazyThumbDirective(size: string, readAttachment?: (id: string) => Promise<Blob>, onUnavailable?: () => void, eager = false) {
  const files = usePathFileAccess()
  const options = {
    size, readAttachment, onUnavailable, eager,
    sandboxUrl: (path: string) => files.sandboxContentUrl?.(path) ?? pathFilesApi.sandboxContentUrl(path),
  }
  return {
    mounted(el: ThumbEl, { value }: { value: string | undefined | null }) { bindLazyThumb(el, value, options) },
    updated(el: ThumbEl, { value, oldValue }: { value: string | undefined | null; oldValue: string | undefined | null }) {
      if (value !== oldValue) bindLazyThumb(el, value, options)
    },
    unmounted(el: ThumbEl) {
      releaseAttachmentUrl(el)
      el._thumbObs?.disconnect(); el._thumbObs = null
      el._thumbGeneration = (el._thumbGeneration ?? 0) + 1
      el._thumbKey = undefined
    },
  }
}
