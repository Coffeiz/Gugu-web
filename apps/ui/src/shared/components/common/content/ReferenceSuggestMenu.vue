<template>
  <Teleport to="body">
    <Transition name="chat-command-pop">
      <div v-if="show" ref="menuRef" data-search-scroll class="reference-picker" role="listbox" :style="menuStyle">
        <div v-if="!loading && !partial && !items.length" class="reference-pick-empty">{{ t('mindEditorUi.noResults', { query }) }}</div>
        <SearchRows v-slot="{ item: row }" :items="flatRows" :height="34" :active="activeRowIndex" :reset-key="query">
          <div v-if="row.kind === 'label'" class="search-list-group-label" role="presentation">{{ row.label }}</div>
          <button v-else class="search-list-item" :class="{ on: row.index === active }" type="button"
                  :title="row.item.label + (row.item.subtitle ? ` · ${row.item.subtitle}` : '')"
                  @mousedown.prevent="$emit('choose', row.item)">
            <ReferenceTypeIcon :type="row.item.type" class="search-list-icon" :size="14" />
            <span class="search-list-title">{{ row.item.label }}</span>
            <span v-if="row.item.subtitle" class="search-list-sub">{{ row.item.subtitle }}</span>
          </button>
        </SearchRows>
        <SearchStatus v-if="loading || partial || (query && items.length)" :loading="loading" :partial="partial" />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import ReferenceTypeIcon from '@/components/common/icons/ReferenceTypeIcon.vue'
import SearchRows from './SearchRows.vue'
import SearchStatus from './SearchStatus.vue'
import { flattenSearchGroups, groupSearchItems } from './searchGroups'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MindRefSuggestItem } from '@/services/api'
import { nextZ, registerPopover } from '@/composables/core/windowz'

defineEmits<{ choose: [item: MindRefSuggestItem] }>()
const { t } = useI18n()
const groupedItems = computed(() => groupSearchItems(
  props.items,
  item => item.type,
  type => t(`mindEditorUi.referenceTypes.${type}`, type),
))
const flatRows = computed(() => flattenSearchGroups(groupedItems.value, (item, index) => `${item.id}-${index}`))
const activeRowIndex = computed(() => {
  const found = flatRows.value.findIndex(row => row.kind === 'item' && row.index === props.active)
  return found >= 0 ? found : undefined
})
const props = defineProps<{
  show: boolean
  anchor?: HTMLElement | null
  position?: { left: number; top: number; bottom: number } | null
  placement?: 'top'
  offsetX?: number
  ownerZ?: number
  query: string
  items: MindRefSuggestItem[]
  partial?: boolean
  loading: boolean
  active: number
}>()
const menuRef = ref<HTMLElement | null>(null)
const menuStyle = ref<Record<string, string>>({})
let unregisterPopover: (() => void) | null = null

function setPopupZ(z: number) {
  menuStyle.value = { ...menuStyle.value, zIndex: `${z}` }
}

function raisePopup() {
  setPopupZ(Math.max(nextZ(), (props.ownerZ ?? 0) + 1))
}

function reposition() {
  if (!props.show || (!props.anchor && !props.position) || !menuRef.value) {
    return
  }
  const anchorRect = props.anchor?.getBoundingClientRect()
  const menuRect = menuRef.value.getBoundingClientRect()
  const margin = 8
  const gap = 8
  const left = props.position?.left ?? anchorRect?.left
  const top = props.position?.top ?? anchorRect?.top
  const bottom = props.position?.bottom ?? anchorRect?.bottom
  if (left == null || top == null || bottom == null) return
  const preferredLeft = left + (props.offsetX ?? 0)
  const width = Math.min(props.offsetX && props.offsetX > 8 ? 380 : 340, window.innerWidth - 2 * margin)
  const maxLeft = Math.max(margin, window.innerWidth - width - margin)
  const clampedLeft = Math.min(Math.max(preferredLeft, margin), maxLeft)
  const style = { ...menuStyle.value, left: `${clampedLeft}px`, width: `${width}px` }
  if (props.placement === 'top') {
    const edge = Math.max(margin, top - gap)
    menuStyle.value = {
      ...style, top: '', bottom: `${window.innerHeight - edge}px`,
      maxHeight: `${Math.min(280, edge - margin)}px`, boxSizing: 'border-box',
    }
    return
  }
  const below = bottom + gap
  const above = top - menuRect.height - gap
  const menuTop = below + menuRect.height <= window.innerHeight - margin
    ? below
    : Math.max(margin, above)
  menuStyle.value = { ...style, top: `${menuTop}px`, bottom: '', maxHeight: '', boxSizing: '' }
}

function scheduleReposition() {
  void nextTick(reposition)
}

watch(() => [props.show, props.query, props.loading, Math.min(12, props.items.length), props.position?.left, props.position?.top, props.position?.bottom, props.anchor, props.offsetX, props.ownerZ, props.placement] as const, (value, oldValue) => {
  if (value[0] && (!oldValue?.[0] || value[9] !== oldValue[9])) raisePopup()
  scheduleReposition()
})
onMounted(() => {
  unregisterPopover = registerPopover(setPopupZ)
  if (props.show) raisePopup()
  window.addEventListener('resize', scheduleReposition)
  window.addEventListener('scroll', scheduleReposition, true)
})
onUnmounted(() => {
  unregisterPopover?.()
  unregisterPopover = null
  window.removeEventListener('resize', scheduleReposition)
  window.removeEventListener('scroll', scheduleReposition, true)
})
</script>

<style>
.reference-picker {
  position: fixed; z-index: 3000; max-height: min(280px, calc(100vh - 16px));
  overflow-y: auto; padding: 5px;
  border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);
  background: var(--popup-surface-bg); box-shadow: var(--elevation-popup);
  backdrop-filter: var(--popup-surface-blur); -webkit-backdrop-filter: var(--popup-surface-blur);
}
.chat-command-pop-enter-active,
.chat-command-pop-leave-active {
  transition: opacity var(--motion-hover-control) var(--motion-ease-standard),
              transform var(--motion-hover-control) var(--motion-ease-standard);
  transform-origin: left bottom;
}
.chat-command-pop-enter-from,
.chat-command-pop-leave-to { opacity: 0; transform: translateY(6px) scale(.97); }
.reference-pick-empty { padding: 10px 12px; color: var(--content-secondary); font-size: 12px; }
.reference-pick-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--content-primary); text-align: left; cursor: pointer; }
.reference-pick-item:hover, .reference-pick-item.on { background: var(--popup-item-bg-hover); }
.reference-pick-icon { flex: 0 0 auto; color: var(--action-primary); }
.reference-pick-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; /* 行高给足：Gugu Noto Sans SC 的下伸部（g/y）超出 em 框，行高不足时被 overflow 裁掉底部 */ line-height: 18px; }
.reference-pick-sub { margin-left: auto; overflow: hidden; color: var(--content-tertiary); font-size: 11px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
</style>
