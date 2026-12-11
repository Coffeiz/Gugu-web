<template>
  <div class="image-generation-preview">
    <figure v-for="example in examples" :key="example.id">
      <ImageGenerationStatus :state="example.state" :aspect-ratio="example.ratio" :seed="`${example.id}-${revision}`" />
      <figcaption>{{ example.label }}</figcaption>
    </figure>
  </div>
  <ActionButton variant="secondary" fit @click="revision++">换一组配色</ActionButton>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import ImageGenerationStatus from '@/components/common/models/ImageGenerationStatus.vue'

const revision = ref(0)
const examples = [
  { id: 'landscape', label: '横图生成中', state: 'running', ratio: 16 / 9 },
  { id: 'image-square', label: '方图生成中', state: 'running', ratio: 1 },
  { id: 'failed', label: '生成失败', state: 'failed', ratio: 16 / 9 },
] as const
</script>

<style scoped>
.image-generation-preview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: var(--space-lg);
  margin-block-end: var(--space-md);
}
.image-generation-preview figure {
  margin: 0;
}
.image-generation-preview figcaption {
  margin-block-start: var(--space-sm);
  color: var(--content-secondary);
  font-size: var(--font-size-sm);
}
</style>
