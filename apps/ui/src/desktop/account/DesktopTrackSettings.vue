<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'
import { desktopData } from '../bridge/bridge'

const { t } = useI18n()
const enabled = ref(false)
const loaded = ref(false)
const saving = ref(false)

onMounted(async () => {
  try {
    enabled.value = (await desktopData.appearance()).shareUsageStatistics === true
    loaded.value = true
  } catch (error) {
    showAppError(errorMessage(error))
  }
})

async function update(value: boolean) {
  if (!loaded.value || saving.value) return
  saving.value = true
  try {
    enabled.value = (await desktopData.updateAppearance({ shareUsageStatistics: value })).shareUsageStatistics === true
  } catch (error) {
    showAppError(errorMessage(error))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="pm-section">
    <div class="pm-field-row">
      <div class="pm-field-desc">
        <h3 class="pm-section-label">{{ t('pageUi.shareUsageStatistics') }}</h3>
        <span class="pm-field-hint">{{ t('pageUi.shareUsageStatisticsHint') }}</span>
      </div>
      <ToggleSwitch :model-value="enabled" :disabled="!loaded || saving"
        :aria-label="t('pageUi.shareUsageStatistics')" @update:model-value="update" />
    </div>
  </section>
</template>

<style scoped>
.pm-section-label { margin: 0; }
</style>
