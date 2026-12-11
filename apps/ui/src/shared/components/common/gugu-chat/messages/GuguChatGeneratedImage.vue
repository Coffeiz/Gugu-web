<template>
  <button type="button" class="generated-chat-image" :style="{ '--generated-image-ratio': aspectRatio }"
    :aria-label="attachmentName(file)" @click="$emit('open', file)">
    <img v-if="file._thumbUrl" :src="file._thumbUrl" :alt="attachmentName(file)" draggable="false"
      @load="showImage" @error="previewUnavailable" />
    <img v-else v-lazy-thumb="imageSource" :alt="attachmentName(file)" decoding="async" draggable="false"
      @load="showImage" @error="previewUnavailable" />
    <ImageGenerationStatus v-if="coverState" :state="coverState" cover />
  </button>
</template>

<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import ImageGenerationStatus from '@/components/common/models/ImageGenerationStatus.vue'
import { chatAttachmentImageKey } from '../conversation/chatPresentationAccess'
import type { ChatFile } from '../chatTypes'
import { makeLazyThumbDirective } from './lazyThumbDirective'
import { attachmentName } from './messageDisplay'

const props = defineProps<{ file: ChatFile; initialAspectRatio?: number }>()
defineEmits<{ open: [file: ChatFile] }>()

const loadedRatio = ref<number>()
const ready = ref(false)
const failed = ref(false)
const imageSource = computed(() => props.file.file_path || props.file.attach_id)
const aspectRatio = computed(() => {
  const { img_width: width, img_height: height } = props.file
  return loadedRatio.value ?? (width && height && width > 0 && height > 0 ? width / height : props.initialAspectRatio ?? 1)
})
watch([imageSource, () => props.file._thumbUrl], () => {
  ready.value = false
  failed.value = false
  loadedRatio.value = undefined
}, { flush: 'sync' })
const coverState = computed(() => {
  if (ready.value) return undefined
  return failed.value || (!imageSource.value && !props.file._thumbUrl) ? 'unavailable' : 'loading'
})

function previewUnavailable() {
  failed.value = true
}

function showImage(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (!image.naturalWidth || !image.naturalHeight) return
  if (!props.file.img_width || !props.file.img_height) loadedRatio.value = image.naturalWidth / image.naturalHeight
  ready.value = true
}

// 聊天虚拟列表已限制挂载范围，成图预览在挂载时立即读取。
const vLazyThumb = makeLazyThumbDirective('card', inject(chatAttachmentImageKey, undefined), previewUnavailable, true)
</script>

<style scoped>
.generated-chat-image {
  position: relative;
  align-self: flex-start;
  box-sizing: border-box;
  /* 图片与遮罩都脱离文档流，先给附件列一个可测量的固有宽度。 */
  inline-size: min(320px, calc(260px * var(--generated-image-ratio)));
  max-inline-size: 100%;
  aspect-ratio: var(--generated-image-ratio);
  overflow: hidden;
  border: 0;
  border-radius: var(--radius-md);
  padding: 0;
  background: var(--surface-soft);
  cursor: pointer;
}

.generated-chat-image:focus-visible {
  outline: 2px solid var(--border-focus);
  outline-offset: 2px;
}

.generated-chat-image img {
  position: absolute;
  inset: 0;
  display: block;
  inline-size: 100%;
  block-size: 100%;
  object-fit: contain;
}

</style>
