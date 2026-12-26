import { useFileDropHover } from '@/composables/files/useFileDropHover'
import { onUnmounted, ref } from 'vue'
import { agentApi } from '@/services/api'
import type { ChatFile } from '../chatTypes'
import { IMG_EXTS } from '../messages/messageDisplay'
import { i18n } from '@/i18n'

export type DraftAttachmentTarget = { isCurrent: () => boolean; append: (file: ChatFile) => boolean }

/**
 * 附件（选择/拖拽/粘贴/暂存上传）+ 语音录制的唯一状态所有权。
 *
 * 由 GuguChat.vue 单次实例化并把结果透传给 GuguChatComposer.vue——不是让
 * Composer 自己调用这个 composable，因为 send() 仍在主组件（Phase 4 前），
 * 需要直接读 pendingAtt 来拼发送 payload；同一个 composable 调两次会拿到
 * 两份互不相干的状态，不是共享同一份。
 */
export function useChatAttachments(options: {
  onDropFiles?: (files: File[]) => Promise<void>
  uploadAttachment?: (file: File, voice?: boolean) => Promise<ChatFile>
  deleteDraftAttachment?: (id: string) => Promise<unknown>
  captureDraftTarget?: () => DraftAttachmentTarget
  onError: (text: string) => void
  onVoiceSent: () => void   // 录完即发：语音上传成功后通知调用方触发 send()
}) {
  const pendingAtt   = ref<ChatFile[]>([])     // 待发送的聊天附件（已上传暂存）
  const attUploading = ref(false)

  async function uploadAttachFiles(files: File[], opts: { voice?: boolean } = {}, target = options.captureDraftTarget?.()) {
    if (!files.length) return 0
    let uploaded = 0
    attUploading.value = true
    try {
      for (const file of files) {
        try {
          const meta: ChatFile = await (options.uploadAttachment ?? agentApi.uploadAttachment)(file, opts.voice)
          // 图片附件：本地 objectURL 立即出预览（暂存附件没有文件库路径，取不到服务端缩略图）
          if (IMG_EXTS.has((meta.ext || '').toLowerCase())) meta._thumbUrl = URL.createObjectURL(file)
          if (target && !target.append(meta)) {
            removeUploadedAttachment(meta)
            continue
          }
          if (!target) pendingAtt.value = [...pendingAtt.value, meta]
          uploaded++
        } catch (err: any) {
          if (!target || target.isCurrent()) options.onError(i18n.global.t('chatUi.attachmentUploadFailed') + (err && err.message ? ` ${err.message}` : ''))
        }
      }
    } finally { attUploading.value = false }
    return uploaded
  }

  async function onFilePicked(e: Event) {
    const target = e.target as HTMLInputElement
    const files = [...(target.files || [])]
    target.value = ''
    await uploadAttachFiles(files)
  }

  // ── 拖入文件添加附件（大小窗都支持）──
  const hover = useFileDropHover()
  const chatDrag = hover.depth
  const isChatDragging = hover.active
  function _dragHasFiles(e: DragEvent) { return [...(e.dataTransfer?.types || [])].includes('Files') }
  const onChatDragEnter = hover.enter
  const onChatDragOver = hover.over
  const onChatDragLeave = hover.leave
  async function onChatDrop(e: DragEvent) {
    if (!_dragHasFiles(e)) return
    e.preventDefault()
    chatDrag.value = 0
    const files = [...(e.dataTransfer?.files || [])]
    if (!files.length) return
    if (!options.onDropFiles) return void await uploadAttachFiles(files)
    attUploading.value = true
    try { await options.onDropFiles(files) }
    finally { attUploading.value = false }
  }
  // ── 粘贴文件/图片添加附件（截图直接 Ctrl+V，纯文本粘贴不受影响）──
  function onPaste(e: ClipboardEvent) {
    const files = [...(e.clipboardData?.items || [])]
      .filter(it => it.kind === 'file')
      .map(it => it.getAsFile())
      .filter((f): f is File => !!f)
    if (!files.length) return
    e.preventDefault()
    uploadAttachFiles(files)
  }
  function removeUploadedAttachment(a: ChatFile) {
    if (a._thumbUrl) URL.revokeObjectURL(a._thumbUrl)   // 未发送即移除，回收 objectURL
    if (a.attach_id) void (options.deleteDraftAttachment ?? agentApi.deleteDraftAttachment)(a.attach_id).catch(() => {})
  }
  function removeAtt(a: ChatFile) {
    removeUploadedAttachment(a)
    pendingAtt.value = pendingAtt.value.filter(x => x.attach_id !== a.attach_id)
  }

  // ── 语音输入：录音 → 上传成附件 → 录完即发（咕咕用 mimo 听懂内容）──
  // 浏览器多录成 webm/opus（mimo 不收）→ 后端 /agent/upload 转 mp3；Safari m4a/Firefox ogg 原生免转。
  const RECORD_WAVE_BARS = 28
  const RECORD_HALF_BARS = RECORD_WAVE_BARS / 2
  const recording    = ref(false)
  const recordSecs   = ref(0)
  const recordLevels = ref<number[]>(Array(RECORD_WAVE_BARS).fill(0))
  let _recorder: MediaRecorder | null = null
  let _recChunks: Blob[] = []
  let _recStream: MediaStream | null = null
  let _recTimer: ReturnType<typeof setInterval> | null = null
  let _recAudioCtx: AudioContext | null = null
  let _recAnalyser: AnalyserNode | null = null
  let _recSource: MediaStreamAudioSourceNode | null = null
  let _recWaveRaf = 0
  let _recLastSampleAt = 0
  let _recMime = ''
  let _recCancelled = false

  function _stopAnalyser() {
    if (_recWaveRaf) { cancelAnimationFrame(_recWaveRaf); _recWaveRaf = 0 }
    try { _recSource?.disconnect() } catch {}
    try { _recAnalyser?.disconnect() } catch {}
    _recSource = null
    _recAnalyser = null
    if (_recAudioCtx) {
      void _recAudioCtx.close().catch(() => {})
      _recAudioCtx = null
    }
    recordLevels.value = Array(RECORD_WAVE_BARS).fill(0)
  }

  function _startAnalyser(stream: MediaStream) {
    _stopAnalyser()
    if (typeof window === 'undefined' || !window.AudioContext) return
    try {
      const ctx = new window.AudioContext()
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.72
      // 仅接入 analyser 采集实时音量，不连接到 destination 以免产生回声啸叫。
      source.connect(analyser)
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      _recAudioCtx = ctx
      _recSource = source
      _recAnalyser = analyser
      const spectrum = new Uint8Array(analyser.frequencyBinCount)
      const smoothed = new Array<number>(RECORD_HALF_BARS).fill(0)
      const lowHz = 90
      const highHz = Math.min(4800, ctx.sampleRate / 2)
      const binHz = ctx.sampleRate / analyser.fftSize
      const bandEdge = (index: number) => lowHz * (highHz / lowHz) ** (index / RECORD_HALF_BARS)
      _recLastSampleAt = 0
      const tick = (now: number) => {
        if (!recording.value || !_recAnalyser) return
        if (now - _recLastSampleAt >= 48) {
          _recLastSampleAt = now
          _recAnalyser.getByteFrequencyData(spectrum)
          // 由中心向两侧镜像展开固定频段，让说话时整条波形原地对称起伏。
          const mirrored = new Array<number>(RECORD_WAVE_BARS).fill(0)
          for (let i = 0; i < RECORD_HALF_BARS; i++) {
            const start = Math.max(1, Math.ceil(bandEdge(i) / binHz))
            const end = Math.min(spectrum.length, Math.max(start + 1, Math.ceil(bandEdge(i + 1) / binHz)))
            let peak = 0
            for (let bin = start; bin < end; bin++) peak = Math.max(peak, spectrum[bin]!)
            const raw = peak < 18 ? 0 : Math.min(1, Math.pow(peak / 225, 0.85))
            const prev = smoothed[i]!
            // 上升快、回落缓，听感更自然。
            const next = raw >= prev ? prev + (raw - prev) * 0.65 : prev * 0.72
            smoothed[i] = next < 0.02 ? 0 : next
            mirrored[RECORD_HALF_BARS - 1 - i] = smoothed[i]!
            mirrored[RECORD_HALF_BARS + i] = smoothed[i]!
          }
          recordLevels.value = mirrored
        }
        _recWaveRaf = requestAnimationFrame(tick)
      }
      _recWaveRaf = requestAnimationFrame(tick)
    } catch {
      _stopAnalyser()
    }
  }
  function _pickRecMime() {
    const cands = ['audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/webm']  // 优先 mimo 原生(m4a/ogg)
    if (window.MediaRecorder)
      for (const m of cands) { try { if (MediaRecorder.isTypeSupported(m)) return m } catch {} }
    return ''
  }
  function _recExt(m: string) {
    if (m.includes('mp4')) return 'm4a'
    if (m.includes('ogg')) return 'ogg'
    if (m.includes('wav')) return 'wav'
    return 'webm'
  }
  async function startRecord() {
    if (recording.value) return
    // getUserMedia 只在安全环境（HTTPS / localhost）可用——http 访问时 navigator.mediaDevices 直接是 undefined、连权限都不弹
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      options.onError(i18n.global.t('chatUi.recordingSecureContext')); return
    }
    if (!window.MediaRecorder) { options.onError(i18n.global.t('chatUi.recordingUnsupported')); return }
    const target = options.captureDraftTarget?.()
    try {
      _recStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = _pickRecMime()
      _recorder = mime ? new MediaRecorder(_recStream, { mimeType: mime }) : new MediaRecorder(_recStream)
      _recMime = _recorder.mimeType || mime || 'audio/webm'
      _recChunks = []; _recCancelled = false
      _recorder.ondataavailable = (e) => { if (e.data && e.data.size) _recChunks.push(e.data) }
      _recorder.onstop = () => _onRecStop(target)
      _recorder.start()
      recording.value = true; recordSecs.value = 0
      _startAnalyser(_recStream)
      _recTimer = setInterval(() => { recordSecs.value++; if (recordSecs.value >= 60) stopRecord() }, 1000)
    } catch (e: any) {
      _stopAnalyser()
      _recStream?.getTracks().forEach(t => t.stop()); _recStream = null
      if (e?.name === 'NotAllowedError') {
        options.onError(i18n.global.t('guguDesktop' in window ? 'chatUi.desktopMicrophoneDenied' : 'chatUi.microphoneDenied'))
      } else {
        options.onError(i18n.global.t('chatUi.recordingFailed') + (e?.message ? ` ${e.message}` : ''))
      }
    }
  }
  function stopRecord()   { if (recording.value && _recorder) { _recCancelled = false; _recorder.stop() } }   // 结束并发送
  function cancelRecord() { if (recording.value && _recorder) { _recCancelled = true;  _recorder.stop() } }   // 丢弃
  async function _onRecStop(target: DraftAttachmentTarget | undefined) {
    recording.value = false
    _stopAnalyser()
    if (_recTimer) { clearInterval(_recTimer); _recTimer = null }
    _recStream?.getTracks().forEach(t => t.stop()); _recStream = null
    const chunks = _recChunks, mime = _recMime, cancelled = _recCancelled
    _recChunks = []; _recorder = null
    if (cancelled || !chunks.length) return
    const blob = new Blob(chunks, { type: mime })
    if (!blob.size) return
    const file = new File([blob], `语音_${Date.now()}.${_recExt(mime)}`, { type: mime })
    const uploaded = await uploadAttachFiles([file], { voice: true }, target)
    if (uploaded > 0 && (!target || target.isCurrent())) options.onVoiceSent()   // 录完即发（含可能已输入的文字）
  }

  onUnmounted(() => {
    _stopAnalyser()
    if (_recTimer) { clearInterval(_recTimer); _recTimer = null }
    _recStream?.getTracks().forEach(t => t.stop()); _recStream = null
  })

  return {
    pendingAtt, attUploading, uploadAttachFiles, onFilePicked,
    chatDrag, isChatDragging, onChatDragEnter, onChatDragOver, onChatDragLeave, onChatDrop, onPaste,
    removeAtt,
    recording, recordSecs, recordLevels, startRecord, stopRecord, cancelRecord,
  }
}
