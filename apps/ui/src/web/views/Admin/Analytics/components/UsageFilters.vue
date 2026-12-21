<template>
  <Checkbox v-model="excludeDev" class="data-header-control" :aria-label="t('adminAnalyticsUi.excludeDevelopers')">
    {{ t('adminAnalyticsUi.excludeDevelopers') }}
  </Checkbox>
  <Checkbox v-model="includeByok" class="data-header-control" :aria-label="t('adminAnalyticsUi.includeByok')">
    {{ t('adminAnalyticsUi.includeByok') }}
  </Checkbox>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Checkbox from '@/components/common/controls/Checkbox.vue'
import { excludeDev, includeByok } from '../_shared'

const { t } = useI18n()
</script>
