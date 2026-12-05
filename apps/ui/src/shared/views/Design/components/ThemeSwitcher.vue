<template>
  <div class="theme-controls" :aria-label="t('layout.switchTheme')">
    <div class="control-cluster">
      <span class="control-label">{{ t('preferences.palette') }}</span>
      <ThemePalettePicker :model-value="palette" @update:model-value="$emit('update:palette', $event)" />
    </div>
    <div v-if="!fixedMono" class="control-cluster">
      <span class="control-label">{{ t('preferences.theme') }}</span>
      <div class="segmented">
        <button v-for="item in families" :key="item" class="family-choice" :class="{ active: family === item }" :aria-pressed="family === item" @click="$emit('update:family', item)">{{ item === 'glass' ? 'Aero' : 'Mono' }}</button>
      </div>
    </div>
    <div v-if="!fixedSystemTheme" class="control-cluster">
      <span class="control-label">{{ t('onboardingUi.style.mode') }}</span>
      <div class="segmented">
        <button v-for="item in themes" :key="item" :class="{ active: modelValue === item }" :aria-pressed="modelValue === item" @click="$emit('update:modelValue', item)">{{ t(item === 'system' ? 'layout.followSystemOption' : `layout.${item}`) }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ThemeFamily, ThemePalette, ThemePreference } from '@/composables/core/useTheme'
import { useI18n } from 'vue-i18n'
import ThemePalettePicker from '@/components/common/controls/ThemePalettePicker.vue'

defineProps<{ modelValue: ThemePreference; family: ThemeFamily; palette: ThemePalette; fixedMono?: boolean; fixedSystemTheme?: boolean }>()
defineEmits<{ 'update:modelValue': [value: ThemePreference]; 'update:family': [value: ThemeFamily]; 'update:palette': [value: ThemePalette] }>()
const { t } = useI18n()
const families: ThemeFamily[] = ['glass', 'mono']
const themes: ThemePreference[] = ['light', 'dark', 'system']
</script>

<style scoped>
.theme-controls { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:var(--space-sm); margin-left:auto; }
.control-cluster { display:flex; align-items:center; gap:var(--space-xs); }
.control-label { color:var(--content-tertiary); font-size:var(--font-size-xs); font-weight:var(--font-weight-medium); letter-spacing:var(--tracking-label); }
.segmented { display:flex; gap: var(--option-gap); padding:var(--space-xs); border:1px solid var(--choice-chip-border); border-radius:var(--choice-chip-radius); background:var(--segmented-track-bg); }
.segmented button { min-width:58px; min-height:var(--choice-chip-min-height); height:var(--choice-chip-min-height); border:1px solid transparent; border-radius:var(--choice-chip-radius); padding:var(--choice-chip-padding); color:var(--choice-chip-fg); background:var(--choice-chip-bg); cursor:pointer; font:var(--font-weight-semibold) var(--font-size-xs) var(--font-sans); transition:background-color var(--motion-hover-control) var(--motion-ease-standard),border-color var(--motion-hover-control) var(--motion-ease-standard),color var(--motion-hover-control) var(--motion-ease-standard),box-shadow var(--motion-hover-control) var(--motion-ease-standard); }
.segmented button:hover { color:var(--choice-chip-fg-hover); background:var(--choice-chip-bg-hover); border-color:var(--choice-chip-border-hover); }
.segmented button.active { color:var(--selection-fg); background:var(--segmented-pill-bg); border-color:var(--choice-chip-border-active); box-shadow:var(--segmented-pill-shadow); }
.segmented button:focus-visible { outline:none; box-shadow:var(--control-focus-shadow); }
@media (max-width:720px) { .theme-controls { width:100%; margin-left:0; justify-content:flex-start; } }
</style>
