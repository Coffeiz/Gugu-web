<script setup lang="ts">
import { useWindowTitle } from '@desktop/useWindowTitle'
import { onMounted, onUnmounted, shallowRef, ref, watch } from 'vue'
import FloatPreviewWindow from '@/components/common/layout/FloatPreviewWindow.vue'
import ConfirmDialog from '@/components/common/overlays/ConfirmDialog.vue'
import AppToast from '@/components/common/feedback/AppToast.vue'
import { previewWindowBridge } from './previewWindowBridge'
import { isTextFallbackCandidate, type PreviewFile, type PreviewWindow } from '@/stores/preview'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'
import type { DesktopPreviewWindowState } from '@gugu/desktop-contracts'
import { finishDesktopSecondaryBoot } from '../windowPresentation'

const preview = shallowRef<PreviewWindow>()
useWindowTitle('Preview', () => {
  const file = preview.value?.file
  const name = file?.displayName
  const ext = file?.ext
  return name && ext && !name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? `${name}.${ext}` : name
})
const failed = ref(false)
watch(preview, () => { void finishDesktopSecondaryBoot() }, { flush: 'post', once: true })
const hideReveal = ref(false)
const windowState = shallowRef<DesktopPreviewWindowState>({ fullscreen: false, pinned: false })
const unsubscribe = previewWindowBridge?.onStateChanged(state => { windowState.value = state })
onUnmounted(() => unsubscribe?.())

onMounted(async () => {
  try {
    if (!previewWindowBridge) { failed.value = true; return }
    void previewWindowBridge.state('read').then(state => {
      if (state.ok) windowState.value = state.result
    }).catch(() => { /* 状态读取失败时仍可打开预览。 */ })
    const reply = await previewWindowBridge.read()
    if (!reply?.ok) { failed.value = true; return }
    hideReveal.value = 'canReveal' in reply.result && reply.result.canReveal === false
    preview.value = {
      id: 1, file: reply.result, reloadToken: 1, siblings: [],
      textFallback: isTextFallbackCandidate(reply.result.ext, reply.result.mimeType),
      x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, zIndex: 1, _idx: 0,
    }
    if (reply.result.gallerySize) {
      preview.value.siblings = Array.from({ length: reply.result.gallerySize }, (_, galleryIndex) => ({ galleryIndex }))
    } else if ('workspaceFile' in reply.result) {
      void previewWindowBridge.siblings().then(siblings => {
        if (siblings.ok && preview.value) preview.value = { ...preview.value, siblings: siblings.result }
      }).catch(() => { /* 同目录列表不可用时仍可预览当前文件。 */ })
    }
  } catch { failed.value = true }
})

async function toggleWindow(action: 'fullscreen' | 'pin') {
  try {
    const reply = await previewWindowBridge?.state(action, !windowState.value[action === 'pin' ? 'pinned' : 'fullscreen'])
    if (reply?.ok === false) showAppError(reply.error.message)
  } catch (error) { showAppError(errorMessage(error)) }
}

let navigating = false
async function navigate(file: PreviewFile) {
  const target = file.galleryIndex ?? file.workspaceFile?.relativePath
  if (!previewWindowBridge || !preview.value || target == null || navigating) return
  navigating = true
  try {
    const reply = await previewWindowBridge.read(target)
    if (reply.ok === false) showAppError(reply.error.message)
    else {
      hideReveal.value = 'canReveal' in reply.result && reply.result.canReveal === false
      preview.value = { ...preview.value, file: reply.result }
    }
  } catch (error) { showAppError(errorMessage(error)) }
  finally { navigating = false }
}

function close() { void previewWindowBridge?.close() }

async function reveal() {
  try {
    const reply = await previewWindowBridge?.reveal()
    if (reply?.ok === false) showAppError(reply.error.message)
  } catch (error) { showAppError(errorMessage(error)) }
}
</script>

<template>
  <FloatPreviewWindow v-if="preview" :win="preview" native-window :hide-native-reveal="hideReveal" :native-state="windowState" @close="close" @reveal="reveal" @navigate="navigate"
    @toggle-fullscreen="toggleWindow('fullscreen')" @toggle-pin="toggleWindow('pin')" />
  <Teleport v-else-if="failed" to="#preview-boot-feedback">
    <p role="alert">{{ $t('pageUi.previewFailed') }}</p>
  </Teleport>
  <ConfirmDialog teleport-to="body" />
  <AppToast />
</template>
