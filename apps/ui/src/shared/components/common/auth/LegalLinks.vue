<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '../icons/Icon.vue'
import BaseModal from '../overlays/BaseModal.vue'
import CloseButton from '../overlays/CloseButton.vue'
import LegalBody from './LegalBody.vue'

defineProps<{ desktop?: boolean; inline?: boolean }>()
const { t } = useI18n()
const legalKeys = { privacy: 'auth.privacy', terms: 'auth.terms' } as const
type LegalPage = keyof typeof legalKeys
const selected = ref<LegalPage>('privacy')
const open = ref(false)
function show(page: LegalPage) {
  selected.value = page
  open.value = true
}
</script>

<template>
  <i18n-t v-if="inline" keypath="auth.acceptLegal" tag="span" scope="global" class="legal-inline">
    <template v-for="(key, page) in legalKeys" #[page]>
      <button v-if="desktop" type="button" @click.stop.prevent="show(page)">{{ t(key) }}</button>
      <RouterLink v-else :to="{ path: '/' + page, query: { from: 'register' } }" @click.stop>{{ t(key) }}</RouterLink>
    </template>
  </i18n-t>
  <div v-else class="legal-links">
    <template v-for="(key, page) in legalKeys" :key="page">
      <button v-if="desktop" type="button" @click="show(page)">{{ t(key) }}<Icon name="action.chevron-next" size="sm" aria-hidden="true" /></button>
      <a v-else :href="'/' + page" target="_blank" rel="noopener">{{ t(key) }}<Icon name="action.chevron-next" size="sm" aria-hidden="true" /></a>
    </template>
  </div>
  <BaseModal v-if="desktop" :show="open" width="660px" teleport-to="body" background="var(--panel-bg)" @close="open = false">
    <section class="legal-panel" role="dialog" aria-labelledby="legal-heading">
      <header class="card-close-anchor">
        <h2 id="legal-heading">{{ t(legalKeys[selected]) }}</h2>
        <CloseButton card-corner :title="t('common.actions.close')" @click="open = false" />
      </header>
      <LegalBody class="legal-scroll" :page="selected" compact />
    </section>
  </BaseModal>
</template>

<style scoped>
.legal-inline :deep(a), .legal-inline :deep(button), .legal-links :is(a, button) {
  font: inherit;
  color: var(--text-primary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
}
.legal-inline :deep(a), .legal-inline :deep(button) { font-weight: 600; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--border-strong); }
.legal-inline :deep(a:hover), .legal-inline :deep(button:hover) { text-decoration-color: currentColor; }
.legal-links { display: flex; gap: var(--space-sm, 8px); font-size: 13px; margin: var(--space-lg) var(--space-xl); flex-wrap: wrap; }
.legal-links a { text-decoration: none; }
.legal-links :is(a, button) { flex: 1 1 120px; display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border: 1px solid var(--border-default); border-radius: var(--radius-sm); transition: background-color var(--motion-hover-control) var(--motion-ease-standard); }
.legal-links :is(a, button):hover { background-color: var(--action-soft); }
.legal-links :is(a, button) :deep(svg) { color: var(--text-secondary); }
.legal-panel { display: flex; flex-direction: column; max-height: 80dvh; min-height: 0; color: var(--text-primary); }
.legal-panel header { padding: 18px 56px 18px 24px; border-bottom: 1px solid var(--content-divider); }
.legal-panel h2 { font-size: 18px; margin: 0; }
.legal-scroll { overflow-y: auto; overscroll-behavior: contain; padding: 16px 24px 24px; }
</style>
