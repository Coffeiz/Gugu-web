<script setup lang="ts">
import { computed, inject } from 'vue'
import { useI18n } from 'vue-i18n'
import type { legalDocuments } from '../../../legal'

const props = defineProps<{ page: 'privacy' | 'terms'; compact?: boolean }>()
const docs = inject<typeof legalDocuments>('gugu-legal')!
const { locale } = useI18n()
const blocks = computed(() => (docs[locale.value as keyof typeof docs] ?? docs['zh-CN'])[props.page].trim().split(/\r?\n\s*\n/))
</script>

<template>
  <article class="legal-body">
    <template v-for="(block, index) in blocks" :key="index">
      <template v-if="block.startsWith('# ')">
        <h1 v-if="!compact" id="legal-heading">{{ block.slice(2) }}</h1>
      </template>
      <h2 v-else-if="block.startsWith('## ')">{{ block.slice(3) }}</h2>
      <p v-else>{{ block }}</p>
    </template>
  </article>
</template>

<style scoped>
.legal-body { line-height: 1.8; font-size: 15px; overflow-wrap: anywhere; }
.legal-body h1 { font-size: 26px; }
.legal-body h2 { margin: 1.4em 0 .4em; font-size: 18px; }
.legal-body p { margin: 0; color: var(--text-secondary); }
.legal-body p:first-of-type { font-size: 12px; color: var(--text-tertiary); }
.legal-scroll { font-size: 14px; line-height: 1.75; }
.legal-scroll h2 { font-size: 15px; margin-top: 20px; }
</style>
