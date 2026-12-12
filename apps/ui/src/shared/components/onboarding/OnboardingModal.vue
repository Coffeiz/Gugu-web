<template>
  <BaseModal
    :show="show"
    width="960px"
    height="720px"
    background="var(--panel-bg)"
    @close="later"
  >
    <div class="onboarding-modal">
      <main class="onboarding-main">
        <section class="onboarding-step">
          <div class="onboarding-visual">
            <Transition name="onboarding-step-fade">
              <div v-show="step === 'locale'" class="onboarding-visual-stage">
                <OnboardingLanguagePreview class="language-preview-host" />
              </div>
            </Transition>
            <Transition name="onboarding-step-fade">
              <div v-show="step === 'features' || step === 'im'" class="onboarding-visual-stage">
                <div class="feature-media-stage" aria-live="polite">
                  <img
                    v-if="featureMediaPrevious"
                    class="onboarding-media feature-media feature-media-previous"
                    :class="{ 'is-fading': featureMediaTransition }"
                    :src="featureMediaPrevious"
                    :alt="mediaAlt"
                  />
                  <img
                    class="onboarding-media feature-media"
                    :class="{ 'is-visible': featureMediaTransition }"
                    :src="featureMediaCurrent"
                    :alt="mediaAlt"
                  />
                </div>
              </div>
            </Transition>
            <Transition name="onboarding-step-fade">
              <div v-show="step === 'style'" class="onboarding-visual-stage theme-visual-stage">
                <OnboardingThemePreview class="theme-preview-host" />
              </div>
            </Transition>
            <Transition name="onboarding-step-fade">
              <div v-show="step === 'model'" class="onboarding-visual-stage">
                <div class="feature-media-stage" aria-live="polite">
                  <img
                    v-if="modelMediaPrevious"
                    class="onboarding-media feature-media feature-media-previous"
                    :class="{ 'is-fading': modelMediaTransition }"
                    :src="modelMediaPrevious"
                    :alt="mediaAlt"
                  />
                  <img
                    class="onboarding-media feature-media"
                    :class="{ 'is-visible': modelMediaTransition }"
                    :src="modelMediaCurrent"
                    :alt="mediaAlt"
                  />
                </div>
              </div>
            </Transition>
            <Transition name="onboarding-step-fade">
              <div v-show="step === 'complete'" class="onboarding-visual-stage complete-visual-stage">
                <OnboardingThemePreview class="complete-preview-host" />
              </div>
            </Transition>
          </div>

          <div class="onboarding-content">
            <div class="content-heading">
              <span class="onboarding-kicker">{{ t('onboardingUi.kicker') }}</span>
              <h1>{{ t(`onboardingUi.steps.${step}`) }}</h1>
              <p>{{ t(`onboardingUi.copy.${step}`) }}</p>
            </div>

            <div class="content-panel">
              <div v-show="step === 'locale'" class="locale-options content-options">
                <button
                  v-for="option in localeOptions"
                  :key="option.value"
                  type="button"
                  class="locale-option"
                  :class="{ selected: locale === option.value }"
                  @click="selectLocale(option.value)"
                >
                  <span class="language-code">{{ option.code }}</span>
                  <span class="locale-copy">
                    <b>{{ option.label }}</b>
                    <small>{{ option.native }}</small>
                  </span>
                  <span class="selection-mark"><RiCheckFill /></span>
                </button>
              </div>

              <div v-show="step === 'features'" class="feature-options content-options">
                  <button
                    v-for="item in featureItems"
                    :key="item.key"
                    type="button"
                    class="feature-option"
                    :class="[`feature-option--${item.key}`, { selected: selectedFeature === item.key }]"
                    :aria-pressed="selectedFeature === item.key"
                    @click="selectFeature(item.key)"
                  >
                  <span class="feature-icon">
                    <Icon :name="item.icon" size="sm" tone="inherit" />
                  </span>
                  <span>
                    <b>{{ t(`onboardingUi.features.${item.key}.title`) }}</b>
                    <small>{{ t(`onboardingUi.features.${item.key}.description`) }}</small>
                  </span>
                </button>
              </div>

              <div v-show="step === 'style'" class="theme-options content-options">
                <ThemeSwitcher
                  :model-value="preference"
                  :family="family"
                  :fixed-mono="fixedMono"
                  :fixed-system-theme="fixedSystemTheme"
                  :palette="palette"
                  @update:model-value="setTheme"
                  @update:family="setFamily"
                  @update:palette="setPalette"
                />
              </div>

              <div v-show="step === 'model'" class="content-options onboarding-model-pane">
                <slot name="model"><ProfileByokPane compact onboarding capability="llm" /></slot>
              </div>

              <div v-show="step === 'im'" class="content-options onboarding-im-options">
                <slot name="im"><OnboardingImSetup /></slot>
              </div>

              <div v-show="step === 'complete'" class="complete-options content-options">
                <div class="complete-option-row">
                  <span class="complete-option-mark"><RiCheckFill /></span>
                  <div><b>{{ t('onboardingUi.steps.locale') }}</b><small>{{ localeLabel }}</small></div>
                </div>
                <div class="complete-option-row">
                  <span class="complete-option-mark"><RiCheckFill /></span>
                  <div><b>{{ t('onboardingUi.steps.style') }}</b><small>{{ t(`preferences.paletteNames.${palette}`) }} · {{ family === 'glass' ? 'Aero' : 'Mono' }} · {{ t(preference === 'system' ? 'layout.followSystemOption' : `layout.${preference}`) }}</small></div>
                </div>
                <div class="complete-option-row">
                  <span class="complete-option-mark"><RiCheckFill /></span>
                  <div><b>{{ t('onboardingUi.steps.model') }}</b><small>{{ t('onboardingUi.demo.optional') }}</small></div>
                </div>
                <div class="complete-option-row">
                  <span class="complete-option-mark"><RiCheckFill /></span>
                  <div><b>{{ t('onboardingUi.steps.im') }}</b><small>{{ t('onboardingUi.imHint') }}</small></div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer class="onboarding-actions app-card-actions" :class="{ 'is-busy': saving }" :aria-busy="saving">
        <ActionButton class="onboarding-action" variant="secondary" @click="later">
          {{ t('onboardingUi.later') }}
        </ActionButton>

        <div class="onboarding-progress" :aria-label="t('onboardingUi.progress')">
          <span
            v-for="item in steps"
            :key="item"
            :class="{ active: item === step, done: isDone(item) }"
          />
        </div>

        <div class="action-group">
          <ActionButton
            class="onboarding-action"
            variant="secondary"
            :class="{ 'action-placeholder': index === 0 }"
            :disabled="index === 0"
            :aria-hidden="index === 0"
            @click="previous"
          >
            {{ t('onboardingUi.previous') }}
          </ActionButton>
          <ActionButton
            class="onboarding-action"
            :disabled="step === 'locale' && !locale"
            @click="next"
          >
            {{ step === 'complete' ? t('onboardingUi.finish') : t('onboardingUi.next') }}
          </ActionButton>
        </div>
      </footer>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RiCheckFill } from '@remixicon/vue'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import OnboardingImSetup from '@/components/onboarding/OnboardingImSetup.vue'
import OnboardingLanguagePreview from '@/components/onboarding/OnboardingLanguagePreview.vue'
import OnboardingThemePreview from '@/components/onboarding/OnboardingThemePreview.vue'
import ProfileByokPane from '@/components/common/profile/ProfileByokPane.vue'
import ThemeSwitcher from '@/views/Design/components/ThemeSwitcher.vue'
import { usePreferencesStore } from '@/stores/preferences'
import { getLocale, type SupportedLocale } from '@/i18n'
import { useTheme, type ThemePreferenceWriter } from '@/composables/core/useTheme'
import {
  flushOnboardingGuideProgress,
  onboardingGuideState,
  queueOnboardingGuideProgress,
  setOnboardingGuideState,
} from '@/composables/onboarding/useOnboardingGuide'

const props = defineProps<{ show: boolean; fixedMono?: boolean; fixedSystemTheme?: boolean; writeAppearance?: ThemePreferenceWriter }>()
const emit = defineEmits<{ (event: 'close'): void }>()
const { t } = useI18n()
const preferences = usePreferencesStore()
const { preference, family, palette, setTheme, setFamily, setPalette } = useTheme(props.writeAppearance)

const steps = ['locale', 'features', 'style', 'model', 'im', 'complete'] as const
type Step = typeof steps[number]

const index = ref(0)
const locale = ref<SupportedLocale>(getLocale())
const saving = ref(false)
const initializedForOpen = ref(false)
const step = computed<Step>(() => steps[index.value])

const mediaAlt = computed(() => t(`onboardingUi.demo.${step.value}.title`))
const featureSlides: Record<string, string[]> = {
  project: ['/onboarding/kanban-drag-1.gif', '/onboarding/file-drag-1.gif'],
  calendar: ['/onboarding/calendar-1.gif'],
  im: ['/onboarding/IM-messages-2.gif', '/onboarding/IM-messages-3.gif'],
}
const featureSequence = ['project', 'calendar', 'im']
const featureDurations: Record<string, number> = {
  '/onboarding/kanban-drag-1.gif': 8030,
  '/onboarding/file-drag-1.gif': 8030,
  '/onboarding/calendar-1.gif': 10030,
  '/onboarding/IM-messages-1.gif': 10030,
  '/onboarding/IM-messages-2.gif': 8030,
  '/onboarding/IM-messages-3.gif': 10030,
}
const selectedFeature = ref('project')
const featureSlideIndex = ref(0)
const featureMediaCurrent = ref(featureSlides.project[0])
const featureMediaPrevious = ref<string | null>(null)
const featureMediaTransition = ref(true)
const featureMedia = computed(() => featureSlides[selectedFeature.value][featureSlideIndex.value] || featureSlides.project[0])
let featureCycleTimer: ReturnType<typeof setTimeout> | null = null
let featureSwapTimer: ReturnType<typeof setTimeout> | null = null
const modelSlides = ['/onboarding/IM-messages-1.gif', '/onboarding/note-write-1.gif']
const modelMediaCurrent = ref(modelSlides[0])
const modelMediaPrevious = ref<string | null>(null)
const modelMediaTransition = ref(true)
const mediaCrossfadeCleanupMs = 1050
const featureMode = ref<'features' | 'im'>('features')
let modelSlideIndex = 0
let modelCycleTimer: ReturnType<typeof setTimeout> | null = null
let modelSwapTimer: ReturnType<typeof setTimeout> | null = null
const localeLabel = computed(() => localeOptions.find(option => option.value === locale.value)?.label || locale.value)

const localeOptions: Array<{ value: SupportedLocale; label: string; native: string; code: string }> = [
  { value: 'zh-CN', label: '简体中文', native: '中文', code: '中' },
  { value: 'en-US', label: 'English', native: 'English', code: 'EN' },
  { value: 'ja-JP', label: '日本語', native: '日本語', code: '日' },
]

const featureItems = [
  { key: 'project', icon: 'navigation.projects' },
  { key: 'calendar', icon: 'navigation.calendar' },
  { key: 'im', icon: 'communication.chat' },
]

function stopFeatureCycle() {
  if (featureCycleTimer) { clearInterval(featureCycleTimer); featureCycleTimer = null }
  if (featureSwapTimer) { clearTimeout(featureSwapTimer); featureSwapTimer = null }
}

function swapFeatureMedia() {
  const nextMedia = featureMedia.value
  if (featureMediaCurrent.value === nextMedia) return
  featureMediaPrevious.value = featureMediaCurrent.value
  featureMediaCurrent.value = nextMedia
  featureMediaTransition.value = false
  if (featureSwapTimer) clearTimeout(featureSwapTimer)
  setTimeout(() => { featureMediaTransition.value = true }, 16)
  featureSwapTimer = setTimeout(() => {
    featureMediaPrevious.value = null
    featureSwapTimer = null
  }, mediaCrossfadeCleanupMs)
}

function selectFeature(key: string) {
  if (!featureSlides[key] || selectedFeature.value === key) return
  selectedFeature.value = key
  featureSlideIndex.value = 0
  swapFeatureMedia()
  scheduleFeatureCycle()
}

function cycleFeature() {
  const slides = featureSlides[selectedFeature.value] || featureSlides.project
  if (featureSlideIndex.value + 1 < slides.length) {
    featureSlideIndex.value += 1
  } else if (featureMode.value === 'features') {
    const currentIndex = featureSequence.indexOf(selectedFeature.value)
    selectedFeature.value = featureSequence[(currentIndex + 1) % featureSequence.length]
    featureSlideIndex.value = 0
  } else {
    featureSlideIndex.value = 0
  }
  swapFeatureMedia()
  scheduleFeatureCycle()
}

function scheduleFeatureCycle() {
  if (featureCycleTimer) clearTimeout(featureCycleTimer)
  featureCycleTimer = setTimeout(cycleFeature, featureDurations[featureMedia.value] || 8000)
}

function startFeatureCycle() {
  stopFeatureCycle()
  scheduleFeatureCycle()
}

function stopModelCycle() {
  if (modelCycleTimer) { clearTimeout(modelCycleTimer); modelCycleTimer = null }
  if (modelSwapTimer) { clearTimeout(modelSwapTimer); modelSwapTimer = null }
}

function cycleModelMedia() {
  modelMediaPrevious.value = modelMediaCurrent.value
  modelSlideIndex = (modelSlideIndex + 1) % modelSlides.length
  modelMediaCurrent.value = modelSlides[modelSlideIndex]
  modelMediaTransition.value = false
  setTimeout(() => { modelMediaTransition.value = true }, 16)
  if (modelSwapTimer) clearTimeout(modelSwapTimer)
  modelSwapTimer = setTimeout(() => {
    modelMediaPrevious.value = null
    modelSwapTimer = null
  }, mediaCrossfadeCleanupMs)
  scheduleModelCycle()
}

function scheduleModelCycle() {
  if (modelCycleTimer) clearTimeout(modelCycleTimer)
  modelCycleTimer = setTimeout(cycleModelMedia, 10030)
}

function startModelCycle() {
  stopModelCycle()
  modelSlideIndex = 0
  modelMediaCurrent.value = modelSlides[0]
  modelMediaPrevious.value = null
  modelMediaTransition.value = true
  scheduleModelCycle()
}

watch(step, (value) => {
  if (value === 'features' || value === 'im') {
    featureMode.value = value
    selectedFeature.value = value === 'features' ? 'project' : 'im'
    featureSlideIndex.value = 0
    featureMediaCurrent.value = featureSlides[selectedFeature.value][0]
    featureMediaPrevious.value = null
    featureMediaTransition.value = true
    startFeatureCycle()
    stopModelCycle()
  } else if (value === 'model') {
    stopFeatureCycle()
    startModelCycle()
  } else {
    stopFeatureCycle()
    stopModelCycle()
  }
})

onBeforeUnmount(() => { stopFeatureCycle(); stopModelCycle() })

// 服务端只决定打开这一轮引导时从哪一步继续；打开后由本地 index 单独驱动 UI。
watch(
  [() => props.show, onboardingGuideState],
  ([visible, value]) => {
    if (!visible) {
      initializedForOpen.value = false
      return
    }
    if (initializedForOpen.value || !value) return
    const saved = value.current_step as Step
    const savedIndex = steps.indexOf(saved)
    index.value = savedIndex >= 0 ? savedIndex : 0
    initializedForOpen.value = true
  },
  { immediate: true },
)

function isDone(item: Step) {
  return steps.indexOf(item) < index.value
}

function selectLocale(value: SupportedLocale) {
  if (locale.value === value) return
  locale.value = value
  void preferences.saveLocale(value)
}

async function later() {
  if (saving.value) return
  saving.value = true
  try {
    await flushOnboardingGuideProgress({
      current_step: steps[index.value],
      completed_steps: onboardingGuideState.value?.completed_steps || [],
      dismissed: true,
    })
  } catch {
    // 关闭引导不应阻塞用户进入主应用。
  } finally {
    saving.value = false
  }
  emit('close')
}

function previous() {
  if (saving.value || index.value <= 0) return
  const targetIndex = index.value - 1
  index.value = targetIndex
  const patch = { current_step: steps[targetIndex], dismissed: false }
  if (onboardingGuideState.value) {
    setOnboardingGuideState({ ...onboardingGuideState.value, ...patch })
  }
  queueOnboardingGuideProgress(patch)
}

async function next() {
  if (saving.value) return
  const fromIndex = index.value
  const currentStep = steps[fromIndex]
  const completed = new Set(onboardingGuideState.value?.completed_steps || [])
  completed.add(currentStep)

  if (currentStep === 'complete') {
    saving.value = true
    try {
      await flushOnboardingGuideProgress({
        current_step: currentStep,
        completed_steps: [...completed],
        completed_at: new Date().toISOString(),
        dismissed: false,
      })
      emit('close')
    } finally {
      saving.value = false
    }
    return
  }

  const targetIndex = fromIndex + 1
  index.value = targetIndex
  const patch = {
    current_step: steps[targetIndex],
    completed_steps: [...completed],
    dismissed: false,
  }
  if (onboardingGuideState.value) {
    setOnboardingGuideState({ ...onboardingGuideState.value, ...patch })
  }
  queueOnboardingGuideProgress(patch)
}
</script>

<style scoped>
.onboarding-modal {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--content-primary);
  background: transparent;
}

.onboarding-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: transparent;
}

/* 所有步骤共享同一个固定骨架：visual 尺寸和内容两栏都不会随步骤重排。 */
.onboarding-step {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-rows: 388px minmax(0, 1fr);
}

.onboarding-visual {
  position: relative;
  z-index: 4;
  min-height: 0;
  overflow: hidden;
  display: grid;
  background: transparent;
}
.onboarding-visual-stage {
  position: relative;
  grid-area: 1 / 1;
  width: 100%;
  height: 100%;
}
.onboarding-step-fade-enter-active,
.onboarding-step-fade-leave-active {
  transition: opacity var(--motion-media-crossfade) var(--motion-ease-standard);
}
.onboarding-step-fade-enter-from,
.onboarding-step-fade-leave-to {
  opacity: 0;
}
.onboarding-step-fade-leave-active {
  position: absolute;
  inset: 0;
}

.onboarding-media {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
}
.feature-media-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
}
.feature-media-stage .onboarding-media {
  -webkit-mask-image: none;
  mask-image: none;
}
.feature-media {
  position: absolute;
  inset: 0;
  z-index: 2;
  opacity: 0;
  pointer-events: none;
}
.feature-media-previous { z-index: 1; opacity: 1; }
.feature-media-previous.is-fading {
  animation: onboarding-media-fade-out var(--motion-media-crossfade) var(--motion-ease-standard) both;
}
.feature-media.is-visible {
  animation: onboarding-media-fade-in var(--motion-media-crossfade) var(--motion-ease-standard) both;
}
@keyframes onboarding-media-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes onboarding-media-fade-out {
  from { opacity: 1; }
  to { opacity: 0; }
}
.language-preview-host {
  width: 100%;
  height: 100%;
}

.onboarding-visual-stage.theme-visual-stage {
  padding: var(--space-lg) 46px 52px;
  box-sizing: border-box;
  background: transparent;
}
.onboarding-visual-stage.complete-visual-stage { background: transparent; }

.theme-preview-host {
  width: 100%;
  height: 100%;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
}
.complete-preview-host {
  width: 100%;
  height: 100%;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 54%, transparent 100%);
}

.onboarding-content {
  position: relative;
  z-index: 3;
  min-height: 0;
  margin-top: -28px;
  display: grid;
  grid-template-columns: minmax(250px, .78fr) minmax(0, 1.22fr);
  align-items: stretch;
  gap: 38px;
  padding: 46px 46px 20px;
  background: transparent;
}

.content-heading {
  min-width: 0;
  align-self: center;
  text-align: left;
}

.onboarding-kicker {
  display: inline-block;
  margin-bottom: var(--space-sm);
  color: var(--content-tertiary);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-semibold);
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
}

.content-heading h1 {
  margin: 0;
  color: var(--content-primary);
  font-size: 28px;
  line-height: 1.2;
  letter-spacing: -.035em;
}

.content-heading p {
  max-width: 330px;
  margin: var(--space-sm) 0 0;
  color: var(--content-secondary);
  font-size: var(--font-size-sm);
  line-height: 1.65;
}

.content-panel {
  min-width: 0;
  min-height: 0;
  display: flex;
  align-items: stretch;
  overflow: visible;
}

.content-options {
  width: 100%;
  min-width: 0;
  min-height: 0;
  margin: 0;
}

.onboarding-im-options {
  display: flex;
  align-items: center;
}

.onboarding-model-pane {
  align-self: stretch;
  overflow-y: auto;
  padding-right: var(--space-sm);
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.locale-options,
.feature-options {
  align-self: center;
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);
}

.locale-option {
  min-width: 0;
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 20px;
  align-items: center;
  gap: var(--space-md);
  min-height: var(--control-lg);
  padding: var(--space-md);
  border: 1px solid var(--workspace-card-border);
  border-radius: var(--card-radius);
  background: var(--workspace-card-bg);
  color: var(--control-fg-strong);
  box-shadow: var(--workspace-card-shadow);
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--motion-hover-control) var(--motion-ease-standard);
}

.locale-option:hover {
  border-color: var(--workspace-card-border-hover);
}

.locale-option:focus-visible {
  outline: 0;
  border-color: var(--border-focus);
}

/* 选中态只突出边缘，不再盖一层 action-soft 蒙版。 */
.locale-option.selected {
  border-color: var(--border-focus);
  background: var(--workspace-card-bg);
}

.language-code {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: var(--control-radius);
  background: var(--action-soft);
  color: var(--action-primary);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-bold);
}

.locale-copy { min-width: 0; }
.locale-copy b,.feature-option b { display: block; color: var(--content-primary); font-size: var(--font-size-sm); line-height: 1.35; }
.locale-copy small,.feature-option small,.complete-option-row small {
  display: block;
  margin-top: var(--space-xs);
  color: var(--content-tertiary);
  font-size: var(--font-size-xs);
  line-height: 1.45;
}

.selection-mark {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border: 1px solid var(--control-border);
  border-radius: 50%;
  color: transparent;
  background: var(--control-bg);
  line-height: 0;
}
.selection-mark :deep(svg),
.complete-option-mark :deep(svg) {
  display: block;
  width: var(--icon-size-xs);
  height: var(--icon-size-xs);
}
.locale-option.selected .selection-mark {
  border-color: var(--action-primary);
  color: var(--content-on-accent);
  background: var(--action-primary-bg);
}

.feature-option {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-md);
  border: 1px solid var(--workspace-card-border);
  border-radius: var(--card-radius);
  background: var(--workspace-card-bg);
  color: var(--content-secondary);
  box-shadow: var(--workspace-card-shadow);
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--motion-hover-control) var(--motion-ease-standard),
    box-shadow var(--motion-hover-control) var(--motion-ease-standard);
}
.feature-option:hover {
  border-color: var(--workspace-card-border-hover);
}
.feature-option:focus-visible,
.feature-option.selected {
  outline: 0;
  border-color: var(--border-focus);
}
.feature-option.selected { animation: onboarding-feature-select var(--motion-hover-control) var(--motion-ease-standard) both; }
@keyframes onboarding-feature-select {
  from { opacity: .72; }
  to { opacity: 1; }
}
.feature-option--project .feature-icon { background: var(--status-info-bg); color: var(--status-info); }
.feature-option--calendar .feature-icon { background: var(--status-warning-bg); color: var(--status-warning); }
.feature-option--im .feature-icon { background: var(--status-success-bg); color: var(--status-success); }
.feature-icon {
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: var(--control-radius);
}

.theme-options {
  align-self: center;
  padding: var(--space-md);
  border: 1px solid var(--workspace-card-border);
  border-radius: var(--card-radius);
  background: var(--workspace-card-bg);
  box-shadow: var(--workspace-card-shadow);
}
.theme-options :deep(.theme-controls) {
  width: 100%;
  margin-left: 0;
  display: grid;
  grid-template-columns: 1fr;
  justify-content: stretch;
  gap: var(--space-sm);
}
.theme-options :deep(.control-cluster) { min-width: 0; justify-content: space-between; }
.theme-options :deep(.segmented) { min-width: 0; flex-wrap: wrap; justify-content: flex-end; }

.complete-options {
  align-self: center;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);
}
.complete-option-row {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md);
  border: 1px solid var(--workspace-card-border);
  border-radius: var(--card-radius);
  background: var(--workspace-card-bg);
  box-shadow: var(--workspace-card-shadow);
}
.complete-option-mark {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--status-success-bg);
  color: var(--status-success);
  line-height: 0;
}
.complete-option-row > div { min-width: 0; }
.complete-option-row b { display: block; font-size: var(--font-size-xs); }
.complete-option-row small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.onboarding-actions {
  position: relative;
  z-index: 5;

  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-md);


  background: transparent;
}

/* 三个导航操作位统一固定尺寸，文案长短不参与布局。 */
.onboarding-actions :deep(.onboarding-action) {
  width: 92px;
  min-width: 92px;
  max-width: 92px;
  flex: 0 0 92px;
}
.onboarding-actions > .onboarding-action { justify-self: start; }
.onboarding-actions.is-busy { pointer-events: none; }
.action-group { justify-self: end; display: flex; align-items: center; gap: var(--space-sm); }
.action-placeholder { visibility: hidden; pointer-events: none; }

.onboarding-progress {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-xs);
}
.onboarding-progress span {
  width: 24px;
  height: 4px;
  border-radius: 999px;
  background: var(--control-bg);
  transition:
    width var(--motion-hover-control) var(--motion-ease-standard),
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    opacity var(--motion-hover-control) var(--motion-ease-standard);
}
.onboarding-progress span.done { background: var(--action-primary); opacity: .42; }
.onboarding-progress span.active { width: 34px; background: var(--action-primary); opacity: 1; }

@media (max-width: 720px) {
  .onboarding-step { grid-template-rows: 318px minmax(0, 1fr); }
  .onboarding-visual-stage.theme-visual-stage { padding: var(--space-md) var(--space-md) 42px; }
  .theme-preview-host {
    min-width: 660px;
    width: 138%;
    height: 138%;
    transform: scale(.72);
    transform-origin: top left;
  }
  .onboarding-content {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--space-md);
    margin-top: -24px;
    padding: 38px var(--space-lg) var(--space-md);
  }
  .content-heading { align-self: start; }
  .content-heading p { max-width: none; }
  .complete-options { grid-template-columns: 1fr; }
  .onboarding-actions {
    grid-template-columns: 92px minmax(0, 1fr) 192px;
    gap: var(--space-sm);
  }
}
</style>
