<template>
  <div class="image-generation-status" :class="{ 'image-generation-status--cover': cover }"
    :data-state="state" :style="effectStyle" role="status">
    <div class="image-generation-status__veil">
      <span class="image-generation-status__label">
        <Icon :name="stateIcons[state]" size="xs" decorative />
        {{ t(state === 'loading' ? 'pageUi.loadingImages' : state === 'unavailable' ? 'viewerUi.imageLoadFailed' : `chatUi.imageGeneration.${state}`) }}
      </span>
    </div>
  </div>
</template>

<script lang="ts">
const stateIcons = {
  queued: 'file.image',
  waiting: 'file.image',
  running: 'file.image',
  loading: 'file.image',
  unavailable: 'status.warning',
  partial: 'status.warning',
  failed: 'status.warning',
  cancelled: 'status.info',
  stopped: 'status.info',
  unknown: 'status.info',
} as const
export type ImageGenerationState = keyof typeof stateIcons
</script>

<script setup lang="ts">
import { computed, useId, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'

const props = defineProps({
  state: { type: String as PropType<ImageGenerationState>, required: true },
  aspectRatio: { type: Number, default: 1 },
  cover: Boolean,
  seed: String,
})
const { t } = useI18n()
const fallbackSeed = useId()
const effectStyle = computed(() => {
  // 同一次生图调用在虚拟列表重新挂载时保持配色。
  const seed = props.seed || fallbackSeed
  let hash = 2166136261
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  const mixed = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
  return {
    '--image-status-ratio': props.aspectRatio,
    '--image-flow-hue': (mixed >>> 0) * (360 / 2 ** 32),
    '--image-flow-primary-saturation': `${45 + (mixed & 15)}%`,
    '--image-flow-secondary-saturation': `${34 + ((mixed >>> 4) & 15)}%`,
    '--image-flow-neutral-saturation': `${10 + ((mixed >>> 8) & 7)}%`,
  }
})
</script>

<style scoped>
.image-generation-status {
  --image-status-accent: var(--action-primary);
  --image-flow-primary: hsl(calc(var(--image-flow-hue) - 22) var(--image-flow-primary-saturation) 54%);
  --image-flow-secondary: hsl(calc(var(--image-flow-hue) + 22) var(--image-flow-secondary-saturation) 67%);
  --image-flow-neutral: hsl(var(--image-flow-hue) var(--image-flow-neutral-saturation) 74%);
  position: relative;
  isolation: isolate;
  overflow: hidden;
  box-sizing: border-box;
  inline-size: min(100%, 320px, calc(260px * var(--image-status-ratio)));
  aspect-ratio: var(--image-status-ratio);
  border: 1px solid var(--control-border);
  border-radius: var(--radius-md);
  background: var(--surface-card-solid);
}

.image-generation-status--cover {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  aspect-ratio: auto;
  border: 0;
  border-radius: inherit;
}
.image-generation-status:is([data-state='failed'], [data-state='unavailable']) {
  --image-status-accent: var(--status-danger);
}
.image-generation-status:is([data-state='partial'], [data-state='unknown']) {
  --image-status-accent: var(--status-warning);
}

.image-generation-status[data-state='running']::before {
  position: absolute;
  inset: -56%;
  background:
    radial-gradient(ellipse at 35% 38%, var(--image-flow-primary), transparent 53%),
    radial-gradient(ellipse at 70% 49%, var(--image-flow-secondary), transparent 56%),
    var(--image-flow-neutral);
  filter: blur(14px);
  animation: image-generation-drift 6s ease-in-out infinite;
  content: '';
}

.image-generation-status[data-state='running']::after {
  position: absolute;
  inset: -42%;
  background:
    radial-gradient(ellipse at 35% 37%, var(--image-flow-neutral), transparent 43%),
    radial-gradient(ellipse at 70% 66%, var(--image-flow-primary), transparent 46%);
  filter: blur(17px);
  animation: image-generation-wash 8s ease-in-out infinite;
  content: '';
}

.image-generation-status__veil {
  position: absolute;
  z-index: 1;
  inset: 0;
  display: grid;
  place-items: center;
  padding: var(--space-sm);
}

.image-generation-status__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  max-inline-size: 100%;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--popup-surface-border);
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--popup-surface-bg), var(--surface-card-solid) 32%);
  color: var(--content-primary);
  box-shadow: var(--popup-surface-shadow);
  backdrop-filter: var(--popup-surface-blur);
  font-size: var(--font-size-xs);
  line-height: var(--line-height-ui);
  text-align: center;
  overflow-wrap: anywhere;
}
.image-generation-status__label :deep(svg) {
  flex: none;
  color: var(--image-status-accent);
}

@keyframes image-generation-drift {
  0%, 100% { transform: translate(-14%, 4%) rotate(-12deg) scale(1.05); }
  32% { transform: translate(16%, -12%) rotate(24deg) scale(1.14); }
  68% { transform: translate(8%, 15%) rotate(-25deg) scale(1.02); }
}

@keyframes image-generation-wash {
  0%, 100% { transform: translate(17%, 13%) rotate(22deg) scale(1.2); opacity: .84; }
  39% { transform: translate(-17%, 3%) rotate(-27deg) scale(.95); opacity: .56; }
  73% { transform: translate(4%, -19%) rotate(34deg) scale(1.06); opacity: .95; }
}

@media (prefers-reduced-motion: reduce) {
  .image-generation-status[data-state='running']::before,
  .image-generation-status[data-state='running']::after {
    animation: none;
  }
}
</style>
