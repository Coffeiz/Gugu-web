<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/icons/Icon.vue'

type AccountAction = { key: string; label: string; icon: string; danger?: boolean; disabled?: boolean }
const props = defineProps<{ label: string; actions: AccountAction[]; compact?: boolean }>()
const emit = defineEmits<{ select: [key: string]; open: [] }>()
const trigger = ref<HTMLButtonElement>()
const popup = ref<HTMLElement>()
const open = ref(false)
const position = ref<Record<string, string>>({})
let anchorObserver: ResizeObserver | undefined

function place() {
  if (!open.value || !trigger.value) return
  const rect = trigger.value.getBoundingClientRect()
  const matchTrigger = props.compact
    && getComputedStyle(trigger.value).getPropertyValue('--account-popup-width').trim() === 'trigger'
  const fitContent = props.compact && !matchTrigger
  const width = fitContent
    ? popup.value?.getBoundingClientRect().width ?? 0
    : Math.min(matchTrigger ? rect.width : Math.max(rect.width, 164), window.innerWidth - 16)
  const left = matchTrigger ? rect.left + (rect.width - width) / 2 : rect.left
  position.value = {
    left: Math.max(8, Math.min(left, window.innerWidth - width - 8)) + 'px',
    bottom: window.innerHeight - rect.top + 8 + 'px',
    ...(fitContent ? {} : { width: width + 'px' }),
    zIndex: '1000',
  }
}

function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}

async function toggle() {
  if (open.value) return close()
  open.value = true
  emit('open')
  place()
  await nextTick()
  if (props.compact) place()
  popup.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
}

function dismiss(event: PointerEvent) {
  if (open.value && event.target instanceof Node && !trigger.value?.contains(event.target) && !popup.value?.contains(event.target))
    close()
}

function escape(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation()
    close(true)
  }
}

onMounted(() => {
  if (props.compact && trigger.value && typeof ResizeObserver !== 'undefined') {
    anchorObserver = new ResizeObserver(place)
    anchorObserver.observe(trigger.value)
  }
  document.addEventListener('pointerdown', dismiss)
  window.addEventListener('keydown', escape, true)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
})
onBeforeUnmount(() => {
  anchorObserver?.disconnect()
  document.removeEventListener('pointerdown', dismiss)
  window.removeEventListener('keydown', escape, true)
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
})
</script>

<template>
  <button ref="trigger" type="button" :aria-label="label" :aria-expanded="open" @click="toggle">
    <slot />
    <Teleport to="body">
      <Transition name="popup">
        <div v-if="open" ref="popup" class="settings-popup" :class="{ 'is-compact': compact }" :style="position" role="group" :aria-label="label">
          <div v-if="$slots.summary" class="account-popup-summary"><slot name="summary" /></div>
          <template v-for="(action, index) in actions" :key="action.key">
            <div v-if="index" class="settings-menu-sep"></div>
            <button type="button" class="settings-menu-item" :class="{ danger: action.danger }" :disabled="action.disabled"
              @click="close(true); emit('select', action.key)">
              <Icon :name="action.icon" size="sm" tone="inherit" />{{ action.label }}
            </button>
          </template>
        </div>
      </Transition>
    </Teleport>
  </button>
</template>

<style src="./account-popup.css"></style>
<style scoped>
.account-popup-summary { display: grid; gap: var(--space-xs); padding: var(--space-sm); border-bottom: 1px solid var(--settings-popup-divider, var(--content-divider)); color: var(--content-primary); font-size: var(--font-size-xs); }
.settings-popup.is-compact {
  inline-size: max-content;
  max-inline-size: calc(100vw - 16px);
}
.settings-popup.is-compact .settings-menu-item {
  white-space: normal;
  overflow-wrap: anywhere;
}
.settings-popup.is-compact .settings-menu-item :deep(svg) { flex-shrink: 0; }
.popup-enter-active, .popup-leave-active { transition: opacity .15s, transform .15s; }
.popup-enter-from, .popup-leave-to { opacity: 0; transform: translateY(6px); }
.settings-menu-item:disabled { opacity: .45; cursor: default; }
</style>
