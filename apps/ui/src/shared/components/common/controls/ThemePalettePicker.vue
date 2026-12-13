<template>
  <div class="theme-palette-picker" role="group" :aria-label="t('preferences.selectPalette')">
    <button v-for="item in palettes" :key="item.value" type="button" class="choice-chip"
      :class="{ active: modelValue === item.value }" :aria-pressed="modelValue === item.value"
      @click="$emit('update:modelValue', item.value)">
      <span class="swatch" :style="{ background: item.color }" aria-hidden="true" />
      {{ t(`preferences.paletteNames.${item.value}`) }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ThemePalette } from '@/composables/core/useTheme'

defineProps<{ modelValue: ThemePalette }>()
defineEmits<{ 'update:modelValue': [value: ThemePalette] }>()
const { t } = useI18n()
const palettes: { value: ThemePalette; color: string }[] = [
  { value: 'neutral', color: '#565b64' },
  { value: 'cafe', color: '#715653' },
  { value: 'red', color: '#a66e73' },
  { value: 'blue', color: '#65789a' },
  { value: 'green', color: '#718a7e' },
]
</script>

<style scoped>
.theme-palette-picker { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-xs); min-width: 0; }
.choice-chip { gap: var(--space-xs); border: 1px solid var(--choice-chip-border); font: inherit; font-size: var(--font-size-xs); cursor: pointer; }
.choice-chip.active { font-weight: var(--font-weight-semibold); }
.choice-chip:focus-visible { outline: none; box-shadow: var(--control-focus-shadow); }
.swatch { width: 12px; height: 12px; flex: 0 0 12px; border-radius: 50%; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--content-primary) 14%, transparent); }
</style>
