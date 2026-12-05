<template>
  <div
    ref="playerRef"
    class="vv-wrap"
    @mouseenter="showBtn"
    @mousemove="showBtn"
    @mouseleave="onMouseLeave"
  >
    <video
      ref="videoRef"
      class="vv-video"
      :src="activeSrc"
      :controls="videoFullscreen"
      controlslist="nofullscreen"
      playsinline
      preload="metadata"
      @volumechange="event => onVolumeChange(event.currentTarget as HTMLVideoElement)"
      @timeupdate="syncTimeline"
      @durationchange="syncTimeline"
      @emptied="syncTimeline"
      @loadedmetadata="onLoadedMetadata"
      @error="onError"
      @enterpictureinpicture="pictureInPicture = true"
      @leavepictureinpicture="pictureInPicture = false"
      @dblclick.prevent="toggleFullscreen"
      @play="onPlay"
      @pause="playing = false"
      @ended="playing = false"
    ></video>

    <div v-if="!error && !videoFullscreen" class="vv-toolbar" :class="{ 'vv-toolbar-visible': flashVisible }">
      <div class="vv-toolbar-row">
        <button type="button" :aria-label="playLabel" :title="playLabel" @click="togglePlay">
          <Icon :name="playing ? 'media.pause' : 'media.play'" :size="16" />
        </button>
        <div class="vv-volume-control" @keydown.esc.stop="volumeOpen = false">
          <button type="button" :aria-label="t('viewerUi.videoVolume')" :title="t('viewerUi.videoVolume')"
            :aria-expanded="volumeOpen" @click="volumeOpen = !volumeOpen">
            <Icon :name="volume === 0 ? 'media.speaker-off' : volume < 0.5 ? 'media.speaker-low' : 'media.speaker-high'" :size="16" />
          </button>
          <div v-if="volumeOpen" class="vv-volume-panel">
            <input class="vv-volume" type="range" min="0" max="1" step="0.01"
              :value="volume" :aria-label="t('viewerUi.videoVolume')" @input="changeVolume" />
          </div>
        </div>
        <span class="vv-time">{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</span>
        <button v-if="canPictureInPicture" type="button"
          :aria-label="pictureInPictureLabel" :title="pictureInPictureLabel"
          :aria-pressed="pictureInPicture" :disabled="!pictureInPicture && !videoReady"
          @click="togglePictureInPicture">
          <Icon :name="pictureInPicture ? 'media.picture-in-picture-exit' : 'media.picture-in-picture'" :size="16" />
        </button>
        <button type="button"
          :aria-label="t(playerFullscreen ? 'viewerUi.exitFullscreen' : 'viewerUi.enterFullscreen')"
          :title="t(playerFullscreen ? 'viewerUi.exitFullscreen' : 'viewerUi.enterFullscreen')"
          @click="toggleFullscreen">
          <Icon :name="playerFullscreen ? 'action.collapse' : 'action.expand'" :size="16" />
        </button>
      </div>
      <input class="vv-progress" type="range" min="0" :max="duration || 1" step="any"
        :style="{ '--vv-progress': progressPercent }" :value="currentTime" :disabled="!duration" :aria-label="t('viewerUi.videoProgress')" @input="seek" />
    </div>

    <Transition name="vv-center-fade">
      <div
        v-if="visible && !error"
        class="vv-center-wrap"
      >
        <button type="button" class="vv-center-btn" :aria-label="playLabel" @click="togglePlay">
          <Icon name="media.play"  v-if="!playing" :size="32" />
          <Icon name="media.pause" v-else :size="32" />
        </button>
      </div>
    </Transition>

    <div v-if="error" class="vv-status vv-error">
      <Icon name="status.warning" :size="32" style="opacity:.5" />
      <span>{{ t('viewerUi.videoUnsupported') }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type PropType } from 'vue'
import Icon from '@/components/common/icons/Icon.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
const props = defineProps({
  src: { type: String, default: null },
  refreshSrc: { type: Function as PropType<() => Promise<string>>, default: undefined },
  /** 宿主预览窗口是否处于系统全屏。 */
  fullscreen: { type: Boolean, default: false },
})

const playerRef = ref<HTMLDivElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const playerFullscreen = ref(false)
const pictureInPicture = ref(false)
const videoReady = ref(false)
const canPictureInPicture = computed(() =>
  Boolean(videoRef.value?.requestPictureInPicture && document.pictureInPictureEnabled),
)
const pictureInPictureLabel = computed(() =>
  t(pictureInPicture.value ? 'viewerUi.exitPictureInPicture' : 'viewerUi.enterPictureInPicture'),
)
const activeSrc = ref(props.src)
const error    = ref(false)
const playing  = ref(false)
/** 鼠标悬停/全屏切换等“临时亮起”的信号，超时后回落。 */
const flashVisible = ref(false)
/** 视频元素自身是否在 DOM 全屏层。 */
const videoFullscreen = ref(false)
/** 中央播放按钮与底栏共用显示计时。 */
const visible = computed(() => !videoFullscreen.value && flashVisible.value)
const playLabel = computed(() => t(playing.value ? 'viewerUi.videoPause' : 'viewerUi.videoPlay'))
const currentTime = ref(0)
const duration = ref(0)
const progressPercent = computed(() => `${duration.value ? Math.min(100, currentTime.value / duration.value * 100) : 0}%`)
const volumeOpen = ref(false)
const volume = ref(readSavedVolume() ?? 1)

function syncTimeline() {
  const video = videoRef.value
  if (!video) return
  videoReady.value = video.readyState >= 1
  duration.value = Number.isFinite(video.duration) ? video.duration : 0
  currentTime.value = video.currentTime
}

function seek(event: Event) {
  const video = videoRef.value
  if (!video || !duration.value) return
  video.currentTime = (event.currentTarget as HTMLInputElement).valueAsNumber
  syncTimeline()
}

function changeVolume(event: Event) {
  const video = videoRef.value
  if (!video) return
  video.volume = (event.currentTarget as HTMLInputElement).valueAsNumber
  onVolumeChange(video)
}

function formatTime(seconds: number) {
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
const VIDEO_VOLUME_KEY = 'gugu_video_volume'

let hideTimer: ReturnType<typeof setTimeout> | null = null
const VIDEO_SOURCE_REFRESH_AFTER_MS = 8 * 60 * 1000
let sourceCreatedAt = Date.now()
let sourceRefreshAttempted = false
let sourceRefreshPromise: Promise<boolean> | null = null
let sourceGeneration = 0
let cancelMetadataWait: (() => void) | null = null
let mounted = true

function readSavedVolume(): number | null {
  try {
    const stored = localStorage.getItem(VIDEO_VOLUME_KEY)
    if (stored === null) return null
    const volume = Number(stored)
    return Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : null
  } catch {
    return null
  }
}

// 媒体元素加载新资源时会把音量重置为默认值，加载期间以及恢复音量引发的
// volumechange 都不代表用户意图，不能写回存储，否则下次打开会退回默认音量。
let mediaLoading = true
let restoringVolume = false

function restoreVolume() {
  const video = videoRef.value
  const volume = readSavedVolume()
  if (!video || volume === null || video.volume === volume) return
  restoringVolume = true
  video.volume = volume
  // volumechange 由媒体元素异步派发，等这一轮事件派发结束再允许持久化。
  setTimeout(() => { restoringVolume = false }, 0)
}

/** 元数据就绪后媒体已完成一次加载重置，此时恢复音量才能真正生效。 */
function onLoadedMetadata() {
  mediaLoading = false
  syncTimeline()
  restoreVolume()
}

function onVolumeChange(video: HTMLVideoElement) {
  volume.value = video.volume
  if (mediaLoading || restoringVolume) return
  try {
    localStorage.setItem(VIDEO_VOLUME_KEY, String(video.volume))
  } catch {
    // 存储不可用时仍可正常调整当前播放器音量。
  }
}

onMounted(restoreVolume)

// ── 显示 / 隐藏 ───────────────────────────────────────
function clearHideTimer() {
  clearTimeout(hideTimer ?? undefined)
  hideTimer = null
}

function showBtn() {
  flashBtn()
}

/** 无法依赖鼠标移动的场景（全屏切换等）临时亮起按钮，指针不在播放器内时自动隐藏。 */
function flashBtn(delay = 1500) {
  clearHideTimer()
  flashVisible.value = true
  hideTimer = setTimeout(() => {
    hideTimer = null
    flashVisible.value = false
    volumeOpen.value = false
  }, delay)
}

function onMouseLeave() {
  clearHideTimer()
  flashVisible.value = false
  volumeOpen.value = false
}

function onFullscreenChanged() {
  const doc = document as Document & { webkitFullscreenElement?: Element | null }
  const fullscreenElement = document.fullscreenElement ?? doc.webkitFullscreenElement
  // 视频进入 DOM 全屏后，兄弟节点上的自绘按钮不在全屏层内。
  videoFullscreen.value = Boolean(fullscreenElement && fullscreenElement === videoRef.value)
  playerFullscreen.value = Boolean(fullscreenElement && fullscreenElement === playerRef.value)
  flashBtn()
}

async function togglePictureInPicture() {
  const video = videoRef.value
  if (!video || !canPictureInPicture.value) return
  try {
    if (document.pictureInPictureElement === video) await document.exitPictureInPicture()
    else await video.requestPictureInPicture()
  } catch {
    pictureInPicture.value = document.pictureInPictureElement === video
  }
  flashBtn()
}

async function toggleFullscreen() {
  try {
    if (playerFullscreen.value) await document.exitFullscreen()
    else await playerRef.value?.requestFullscreen()
  } catch {
    onFullscreenChanged()
  }
}

watch(() => props.fullscreen, () => flashBtn())

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChanged)
  document.addEventListener('webkitfullscreenchange', onFullscreenChanged)
})

// ── 视频控制 ──────────────────────────────────────────
watch(() => props.src, (src) => {
  sourceGeneration += 1
  activeSrc.value = src
  sourceCreatedAt = Date.now()
  sourceRefreshAttempted = false
  error.value   = false
  playing.value = false
  if (videoRef.value) {
    mediaLoading = true
    restoreVolume()
    videoRef.value.load()
  }
})

function sourceNeedsRefresh() {
  return Date.now() - sourceCreatedAt >= VIDEO_SOURCE_REFRESH_AFTER_MS
}

function isAbortError(reason: unknown) {
  return reason instanceof DOMException && reason.name === 'AbortError'
}

function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>
    const cleanup = () => {
      clearTimeout(timer)
      video.removeEventListener('loadedmetadata', onLoaded)
      video.removeEventListener('error', onFailed)
      cancelMetadataWait = null
    }
    const finish = (reason?: unknown) => {
      cleanup()
      if (reason) reject(reason)
      else resolve()
    }
    const onLoaded = () => finish()
    const onFailed = () => finish(new Error('视频源刷新后仍无法读取媒体信息'))
    cancelMetadataWait = () => finish(new DOMException('播放器已关闭', 'AbortError'))
    timer = setTimeout(() => finish(new Error('等待视频源刷新超时')), 15_000)
    video.addEventListener('loadedmetadata', onLoaded, { once: true })
    video.addEventListener('error', onFailed, { once: true })
    video.load()
  })
}

async function refreshSource(resumePlayback: boolean): Promise<boolean> {
  if (!props.refreshSrc || sourceRefreshAttempted) return false
  if (sourceRefreshPromise) return sourceRefreshPromise

  const video = videoRef.value
  if (!video) return false
  const generation = sourceGeneration
  sourceRefreshAttempted = true
  const position = video.currentTime
  sourceRefreshPromise = (async () => {
    try {
      video.pause()
      const newSrc = await props.refreshSrc?.()
      if (!mounted || generation !== sourceGeneration || !newSrc) return false
      mediaLoading = true
      activeSrc.value = newSrc
      sourceCreatedAt = Date.now()
      error.value = false
      await nextTick()
      if (!mounted || generation !== sourceGeneration || !videoRef.value) return false
      await waitForMetadata(videoRef.value)
      // 等待媒体元数据期间可能已切换到另一条视频，不能把旧视频进度/播放状态应用到新源。
      if (!mounted || generation !== sourceGeneration || !videoRef.value) return false
      if (Number.isFinite(position)) videoRef.value.currentTime = position
      sourceRefreshAttempted = false
      if (resumePlayback) await videoRef.value.play()
      return true
    } catch (reason) {
      if (mounted && !isAbortError(reason)) error.value = true
      return false
    } finally {
      sourceRefreshPromise = null
    }
  })()
  return sourceRefreshPromise
}

function onError() {
  if (sourceRefreshPromise) return
  if (sourceNeedsRefresh() && props.refreshSrc && !sourceRefreshAttempted) {
    void refreshSource(!videoRef.value?.paused)
    return
  }
  // 加载彻底失败时不再拦截音量持久化，避免媒体永远等不到元数据。
  mediaLoading = false
  error.value = true
}

function onPlay() {
  playing.value = true
  if (sourceNeedsRefresh() && props.refreshSrc && !sourceRefreshAttempted) {
    void refreshSource(true)
  }
}

async function togglePlay() {
  const v = videoRef.value
  if (!v) return
  if (!v.paused) {
    v.pause()
    flashBtn()
    return
  }
  if (sourceNeedsRefresh() && props.refreshSrc && !sourceRefreshAttempted) {
    if (!await refreshSource(false)) return
  }
  try {
    await v.play()
  } catch (reason) {
    // 用户快速暂停、切源或关闭播放器时，浏览器会正常拒绝尚未完成的 play()。
    if (isAbortError(reason)) return
    if (sourceNeedsRefresh() && props.refreshSrc && !sourceRefreshAttempted) {
      await refreshSource(true)
    } else {
      error.value = true
    }
  }
  flashBtn()
}

onUnmounted(() => {
  mounted = false
  clearTimeout(hideTimer ?? undefined)
  cancelMetadataWait?.()
  document.removeEventListener('fullscreenchange', onFullscreenChanged)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChanged)
})
</script>

<style scoped>
.vv-wrap {
  --vv-bottom-scrim: color-mix(in srgb, var(--surface-scrim) 35%, black 65%);
  --vv-control-glass: color-mix(in srgb, var(--vv-bottom-scrim) 66%, transparent);
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0e0f14;
}

.vv-video {
  width: 100%;
  height: 100%;
  object-fit: contain;
  outline: none;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}

.vv-video::-webkit-media-controls-fullscreen-button {
  display: none;
}

.vv-toolbar {
  position: absolute;
  z-index: 2;
  inset-inline: var(--space-sm);
  inset-block-end: var(--space-sm);
  display: grid;
  gap: var(--space-xs);
  color: white;
  --vv-controls-opacity: 0;
  pointer-events: none;
}
.vv-toolbar::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset-inline: calc(-1 * var(--space-sm));
  inset-block: auto calc(-1 * var(--space-sm));
  height: clamp(120px, 32vh, 320px);
  background: linear-gradient(
    to bottom,
    transparent,
    color-mix(in srgb, var(--vv-bottom-scrim) 8%, transparent) 24%,
    color-mix(in srgb, var(--vv-bottom-scrim) 30%, transparent) 48%,
    color-mix(in srgb, var(--vv-bottom-scrim) 63%, transparent) 72%,
    color-mix(in srgb, var(--vv-bottom-scrim) 89%, transparent) 90%,
    var(--vv-bottom-scrim)
  );
  pointer-events: none;
}
.vv-toolbar-visible, .vv-toolbar:has(:focus-visible) {
  --vv-controls-opacity: 1;
  pointer-events: auto;
}
.vv-toolbar::before,
.vv-toolbar button,
.vv-volume-panel,
.vv-time,
.vv-progress {
  opacity: var(--vv-controls-opacity);
  transition: opacity var(--motion-fast, 150ms) ease;
}
.vv-toolbar-row { display: flex; align-items: center; gap: var(--space-xs); }
.vv-toolbar button,
.vv-volume-panel {
  display: grid;
  place-items: center;
  min-height: var(--control-sm);
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--vv-control-glass);
  backdrop-filter: blur(12px);
  color: inherit;
  transition: background-color var(--motion-fast, 150ms) ease, opacity var(--motion-fast, 150ms) ease;
}
.vv-toolbar button { width: var(--control-sm); cursor: pointer; }
.vv-toolbar button:hover, .vv-volume-panel:hover { background: color-mix(in srgb, var(--vv-control-glass) 88%, white); }
.vv-toolbar input { color: white; accent-color: white; }
.vv-progress {
  --vv-track: color-mix(in srgb, currentColor 26%, transparent);
  --vv-played: color-mix(in srgb, currentColor 78%, transparent);
  display: block;
  appearance: none;
  width: 100%;
  height: var(--space-lg);
  margin: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  cursor: pointer;
  background: linear-gradient(to right, var(--vv-played) var(--vv-progress), var(--vv-track) var(--vv-progress))
    center / 100% var(--space-xs) no-repeat;
}
.vv-progress::-webkit-slider-thumb {
  appearance: none;
  width: var(--space-sm);
  height: var(--space-sm);
  border: 0;
  border-radius: 50%;
  background: currentColor;
  opacity: 0;
}
.vv-progress::-moz-range-thumb {
  width: var(--space-sm);
  height: var(--space-sm);
  border: 0;
  border-radius: 50%;
  background: currentColor;
  opacity: 0;
}
.vv-progress:is(:hover, :focus-visible)::-webkit-slider-thumb { opacity: 1; }
.vv-progress:is(:hover, :focus-visible)::-moz-range-thumb { opacity: 1; }
.vv-volume-control { position: relative; }
.vv-volume-panel {
  position: absolute;
  inset-block-end: calc(100% + var(--space-xs));
  inset-inline: 0;
  padding-block: var(--space-sm);
  transform-origin: bottom center;
}
.vv-volume {
  writing-mode: vertical-lr;
  direction: rtl;
  width: var(--space-md);
  height: calc(2 * var(--control-lg));
  margin: 0;
}
.vv-volume { appearance: none; background: transparent; }
.vv-volume::-webkit-slider-runnable-track {
  width: calc(var(--space-xs) * 0.75);
  border-radius: 2px;
  background: color-mix(in srgb, currentColor 55%, transparent);
}
.vv-volume::-webkit-slider-thumb {
  appearance: none;
  width: var(--space-sm);
  height: var(--space-sm);
  margin-inline-start: 0;
  margin-block-start: -3px;
  border-radius: 50%;
  background: currentColor;
}
.vv-volume::-moz-range-track {
  width: calc(var(--space-xs) * 0.75);
  border-radius: 2px;
  background: color-mix(in srgb, currentColor 55%, transparent);
}
.vv-volume::-moz-range-thumb {
  width: var(--space-sm);
  height: var(--space-sm);
  border: 0;
  border-radius: 50%;
  background: currentColor;
}
.vv-time {
  margin-inline-end: auto;
  padding-inline: var(--space-xs);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-shadow: 0 1px 4px black, 0 1px 2px black;
}

/* ── 中心按钮容器 ── */
.vv-center-wrap {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: calc(2 * var(--control-sm));
  height: calc(2 * var(--control-sm));
  color: white;
  border-radius: 50%;
  background: var(--vv-control-glass);
  backdrop-filter: blur(12px);
  transition: background-color var(--motion-fast, 150ms) ease, opacity var(--motion-fast, 150ms) ease;
}
.vv-center-fade-enter-from,
.vv-center-fade-leave-to { opacity: 0; }
.vv-center-fade-leave-active { pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .vv-toolbar::before, .vv-toolbar button, .vv-volume-panel,
  .vv-time, .vv-progress, .vv-center-wrap { transition: none; }
}
.vv-center-wrap:hover { background: color-mix(in srgb, var(--vv-control-glass) 88%, white); }

/* ── 按钮 ── */
.vv-center-btn {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: none;
  appearance: none;
  -webkit-appearance: none;
  outline: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  pointer-events: auto;
  z-index: 1;
  background: transparent;
  color: white;
  -webkit-tap-highlight-color: transparent;
  transition: color 0.2s;
}
.vv-center-btn svg {
  display: block;
  width: var(--control-sm);
  height: var(--control-sm);
}
.vv-center-btn :deep(svg.app-icon) {
  width: var(--control-sm) !important;
  height: var(--control-sm) !important;
}
.vv-center-wrap:hover .vv-center-btn {
  filter: brightness(1.15);
}
.vv-center-btn:focus,
.vv-center-btn:active {
  outline: none;
  background: transparent;
}

/* ── 状态占位 ── */
.vv-status {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-size: 13px;
}
.vv-error { color: rgba(200, 180, 160, 0.7); }
</style>
