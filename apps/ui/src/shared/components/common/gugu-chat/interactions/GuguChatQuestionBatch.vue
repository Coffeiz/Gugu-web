<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import Icon from '@/components/common/icons/Icon.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import FlipChevron from '@/components/common/controls/FlipChevron.vue'
import MarkdownView from '@/components/common/content/MarkdownView.vue'
import type { ChatQuestion } from '../chatTypes'

const props = defineProps<{ questions: ChatQuestion[]; disabled: boolean }>()
const emit = defineEmits<{ submit: [answers: string]; cancel: [] }>()
const step = ref(0)
const drafts = ref(props.questions.map(item => ({ ids: [] as string[], text: '', custom: !item.options?.length })))
const question = computed(() => props.questions[step.value]!)
const draft = computed(() => drafts.value[step.value]!)
const answerInput = ref<HTMLTextAreaElement>()
const multiple = computed(() => question.value.selection_mode === 'multiple')
const complete = (answer: typeof draft.value) => Boolean(answer.custom ? answer.text.trim() : answer.ids.length)
const last = computed(() => step.value === props.questions.length - 1)

function toggle(id: string) {
  const current = draft.value
  const selected = current.ids.includes(id)
  current.custom = false
  current.ids = selected ? current.ids.filter(value => value !== id)
    : multiple.value ? [...current.ids, id] : [id]
}

async function toggleCustom() {
  draft.value.custom = !draft.value.custom
  draft.value.ids = []
  if (!draft.value.custom) return
  await nextTick()
  answerInput.value?.focus()
}

function advance() {
  if (!complete(draft.value) || props.disabled) return
  if (!last.value) {
    step.value++
    return
  }
  if (!drafts.value.every(complete)) return
  emit('submit', JSON.stringify(props.questions.map((item, index) => {
    const answer = drafts.value[index]!
    return { question_id: item.id, ...(answer.custom ? { text: answer.text.trim() } : { option_ids: answer.ids }) }
  })))
}
</script>

<template>
  <form class="question-batch is-choice" :class="{ 'is-multiple-choice': multiple }" @submit.prevent="advance">
    <div class="question-progress" role="status" :aria-label="$t('pageUi.questionProgress', { current: step + 1, total: questions.length })"
      :style="{ '--question-progress': (step + 1) / questions.length * 100 + '%' }">
      <span aria-hidden="true">{{ step + 1 }}/{{ questions.length }}</span>
    </div>
    <div class="question-title">{{ question.title }}</div>
    <MarkdownView v-if="question.body" class="question-body" :text="question.body" />
    <div v-if="question.options?.length" class="interaction-actions" role="group" :aria-label="question.title">
      <div class="question-selection-mode">{{ $t(multiple ? 'pageUi.questionMultipleChoice' : 'pageUi.questionSingleChoice') }}</div>
      <ActionButton v-for="option in question.options" :key="option.id" class="interaction-option"
        :class="{ 'is-selected': draft.ids.includes(option.id) }" type="button" fit variant="secondary"
        :disabled="disabled" :role="multiple ? 'checkbox' : undefined"
        :aria-checked="multiple ? draft.ids.includes(option.id) : undefined"
        :aria-pressed="multiple ? undefined : draft.ids.includes(option.id)" @click="toggle(option.id)">
        <span class="interaction-choice-marker" aria-hidden="true">
          <Icon v-if="draft.ids.includes(option.id)" name="status.success" :size="13" />
        </span>
        <span class="interaction-choice-label">{{ option.label }}</span>
        <Icon v-if="!multiple" class="interaction-choice-arrow"
          name="action.chevron-next" :size="15" aria-hidden="true" />
      </ActionButton>
      <ActionButton class="interaction-option is-custom-choice" :class="{ 'is-selected': draft.custom }"
        type="button" fit variant="secondary" :disabled="disabled" :aria-pressed="draft.custom"
        :aria-expanded="draft.custom" @click="toggleCustom">
        <span class="interaction-choice-marker" aria-hidden="true">
          <Icon :name="draft.custom ? 'status.success' : 'action.edit'" :size="13" />
        </span>
        <span class="interaction-choice-label">{{ $t('pageUi.customAnswer') }}</span>
        <FlipChevron :open="draft.custom" aria-hidden="true" />
      </ActionButton>
    </div>
    <textarea v-if="draft.custom" ref="answerInput" v-model="draft.text" class="form-input control-resizable"
      rows="2" maxlength="2000" :disabled="disabled"
      :aria-label="$t('pageUi.textAnswer', { title: question.title })" :placeholder="$t('pageUi.enterAnswer')" />
    <div class="question-controls">
      <ActionButton type="button" fit variant="secondary" :disabled="disabled" @click="emit('cancel')">{{ $t('pageUi.cancelQuestions') }}</ActionButton>
      <ActionButton v-if="step > 0" type="button" fit variant="secondary" :disabled="disabled" @click="step--">{{ $t('pageUi.previousQuestion') }}</ActionButton>
      <ActionButton type="submit" fit :disabled="disabled || !complete(draft)">{{ last ? $t('pageUi.submitAnswers') : $t('pageUi.nextQuestion') }}</ActionButton>
    </div>
  </form>
</template>

<style scoped>
.question-batch { display: grid; gap: var(--space-sm); }
.question-body { min-width: 0; color: var(--content-secondary); overflow-wrap: anywhere; }
.question-body :deep(:first-child) { margin-block-start: 0; }
.question-body :deep(:last-child) { margin-block-end: 0; }
.question-progress {
  position: absolute;
  inset-block-start: 15px;
  inset-inline-end: 15px;
  display: grid;
  place-items: center;
  inline-size: 32px;
  block-size: 32px;
  border-radius: 50%;
  background: conic-gradient(var(--action-primary) var(--question-progress), var(--content-divider) 0);
  color: var(--content-secondary);
  font-size: var(--font-size-xs);
}
.question-progress span {
  display: grid;
  place-items: center;
  inline-size: 28px;
  block-size: 28px;
  border-radius: 50%;
  background: var(--surface-card-solid);
}
.question-title { font-weight: var(--font-weight-semibold); }
.question-selection-mode { color: var(--content-secondary); font-size: var(--font-size-xs); }
.question-controls { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
.question-controls { justify-content: flex-end; }

</style>

<style scoped src="./interaction-choice.css"></style>
