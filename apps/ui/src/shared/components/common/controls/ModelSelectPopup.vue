<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { modelOrigin } from '@/utils/modelProviders'
import SelectPopup from './SelectPopup.vue'

const props = defineProps<{
  device?: boolean
  modelValue: string
  options: Array<{ value: string; label: string; disabled?: boolean }>
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const groups = computed(() => (['cloud', 'host', 'account', 'server', 'custom'] as const).map(source => ({
  source,
  title: t('chatComposer.' + (props.device && source === 'custom' ? 'device' : source) + 'Models'),
  options: props.options.filter(option => modelOrigin(option.value) === source),
})).filter(group => group.options.length))
const selectedLabel = computed(() => {
  const option = props.options.find(item => item.value === props.modelValue)
  if (!option || (groups.value.length < 2 && !props.modelValue.startsWith('web_'))) return ''
  const group = groups.value.find(item => item.source === modelOrigin(option.value))
  return option.label + ' · ' + group?.title
})
</script>

<template>
  <SelectPopup :model-value="modelValue" :options="options" :selected-label="selectedLabel"
    auto-flip @update:model-value="emit('update:modelValue', $event)">
    <template #options="{ select }">
      <template v-for="(group, index) in groups" :key="group.source">
        <div class="chat-model-section chat-model-group-title" :class="{ 'chat-model-group-title--divided': index > 0 }">{{ group.title }}</div>
        <button v-for="option in group.options" :key="option.value" type="button"
          class="popup-menu-item chat-composer-option" :class="{ active: modelValue === option.value }"
          :disabled="option.disabled" @mousedown.prevent @click="select(option.value)"><span>{{ option.label }}</span></button>
      </template>
    </template>
  </SelectPopup>
</template>

<style scoped src="./model-menu.css"></style>
