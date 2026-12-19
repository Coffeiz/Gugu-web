<template>
  <button v-if="canPreview" type="button" class="viewed-image" :style="{ aspectRatio: ratio }"
    :aria-label="label" :title="failed ? t('viewerUi.imageLoadFailed') : label" @click="open">
    <Icon v-if="failed" name="file.image" :size="18" />
    <img v-else-if="file.reference" :src="thumbnail" loading="lazy" alt="" @error="failed = true" />
    <img v-else v-lazy-thumb="file.file_path || file.attach_id" alt="" @error="failed = true" />
  </button>
  <div v-else class="viewed-image-info" :aria-label="label">
    <span class="viewed-image-icon"><Icon name="file.image" :size="18" /></span>
    <span class="viewed-image-info-text">
      <span>{{ label }}</span>
      <span class="viewed-image-meta">{{ format }}<template v-if="dimensions"> · {{ dimensions }}</template></span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'
import { decodeMindFileReference } from '@/composables/mind/fileReference'
import { usePathFileAccess } from '@/services/pathFileAccess'
import type { ChatFile, ChatReference } from '../../chatTypes'
import { chatAttachmentImageKey } from '../../conversation/chatPresentationAccess'
import { makeLazyThumbDirective } from '../lazyThumbDirective'

const props = defineProps<{ file: ChatFile & { reference?: string }; index: number }>()
const emit = defineEmits<{ openFile: [file: ChatFile]; referenceClick: [reference: ChatReference] }>()
const { t } = useI18n()
const files = usePathFileAccess()
const failed = ref(false)
const canPreview = computed(() => Boolean(props.file.reference || props.file.file_path || props.file.attach_id))
const format = computed(() => (props.file.ext ?? '').toUpperCase())
const dimensions = computed(() => props.file.img_width && props.file.img_height
  ? `${props.file.img_width} × ${props.file.img_height}` : '')
const vLazyThumb = makeLazyThumbDirective('card', inject(chatAttachmentImageKey, undefined), () => { failed.value = true })
const ratio = computed(() => Math.max(0.45, Math.min(1.8, (props.file.img_width || 1) / (props.file.img_height || 1))))
const label = computed(() => props.file.file_path?.split('/').pop()?.replace(/\.[^.]+$/u, '') || `${t('agent.image')} ${props.index}`)
const thumbnail = computed(() => {
  const id = props.file.reference
  if (!id) return
  const file = decodeMindFileReference(id)
  return file ? files.thumbnailUrl(file) : files.systemReferenceUrl?.(id, true)
})
function open() {
  if (props.file.reference) emit('referenceClick', { type: 'file', id: props.file.reference, label: label.value })
  else emit('openFile', { ...props.file, kind: 'image', name: label.value })
}
</script>

<style scoped>
.viewed-image {
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; block-size: 80px; max-width: 100%; padding: 0;
  border: 1px solid var(--panel-divider); border-radius: var(--radius-sm);
  background: var(--surface-soft-hover); color: var(--content-secondary); overflow: hidden; cursor: zoom-in;
  transition: border-color var(--motion-hover-control) var(--motion-ease-standard);
}
.viewed-image:hover { border-color: var(--content-secondary); }
.viewed-image img { width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: cover; }
.viewed-image-info {
  display: flex; align-items: center; gap: var(--space-sm);
  padding: var(--space-sm);
  border: 1px solid var(--panel-divider);
  border-radius: var(--radius-sm);
  background: var(--surface-soft-hover);
  color: var(--content-primary);
  font-size: var(--font-size-xs);
}
.viewed-image-icon {
  display: grid; flex: none; place-items: center;
  inline-size: 32px; block-size: 32px;
  border: 1px solid var(--panel-divider);
  border-radius: var(--radius-sm);
  color: var(--content-secondary);
}
.viewed-image-info-text { display: grid; gap: 2px; }
.viewed-image-meta { color: var(--content-secondary); font-variant-numeric: tabular-nums; }
</style>
