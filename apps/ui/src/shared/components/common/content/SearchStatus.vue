<template>
  <div class="search-status" role="status">
    {{ t(loading ? 'common.searching' : partial ? 'common.desktopSearchPartial' : 'common.searchComplete') }}
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
defineProps<{ loading: boolean; partial?: boolean }>()
const { t } = useI18n()
</script>

<style scoped>
.search-status {
  padding: var(--space-xs) var(--space-sm);
  color: var(--content-tertiary);
  text-align: center;
  font-size: 11px;
  line-height: 16px;
}
</style>
