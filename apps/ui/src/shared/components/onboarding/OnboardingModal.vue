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
              <div :key="media || step" class="onboarding-visual-stage" :class="{ 'is-wide': clip === 'workflow', 'is-live': !media || mediaFailed }">
                <OnboardingLanguagePreview v-if="step === 'locale'" :desktop="props.desktop" />
                <OnboardingThemePreview v-else-if="!media || mediaFailed" :desktop="props.desktop" class="theme-preview-host" />
                <video
                  v-else
                  :src="media"
                  :aria-label="mediaAlt"
                  autoplay muted playsinline disablepictureinpicture
                  @ended="advanceMedia"
                  @error="mediaFailed = true"
                />
                <div v-if="props.desktop && (!media || mediaFailed || hasTitleBar)" class="window-buttons" aria-hidden="true">
                  <span v-if="mac" class="traffic-lights"><i /><i /><i /></span>
                  <span v-else class="window-actions">─　□　×</span>
                </div>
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
                  :fixed-system-theme="fixedSystemTheme"
                  :palette="palette"
                  @update:model-value="setTheme"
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
                  <div><b>{{ t('onboardingUi.steps.style') }}</b><small>{{ t(`preferences.paletteNames.${palette}`) }} · {{ t(preference === 'system' ? 'layout.followSystemOption' : `layout.${preference}`) }}</small></div>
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
import { computed, ref, watch } from 'vue'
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

const props = defineProps<{ show: boolean; desktop?: boolean; fixedSystemTheme?: boolean; writeAppearance?: ThemePreferenceWriter }>()
const emit = defineEmits<{ (event: 'close'): void }>()
const { t } = useI18n()
const preferences = usePreferencesStore()
const { preference, palette, setTheme, setPalette } = useTheme(props.writeAppearance)

const steps = ['locale', 'features', 'style', 'model', 'im', 'complete'] as const
type Step = typeof steps[number]

const index = ref(0)
const locale = ref<SupportedLocale>(getLocale())
const saving = ref(false)
const initializedForOpen = ref(false)
const step = computed<Step>(() => steps[index.value])

const mediaAlt = computed(() => t(`onboardingUi.demo.${step.value}.title`))
const mac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
const featureSlides = {
  project: ['project', 'files'],
  calendar: ['calendar'],
  im: ['feedback', 'delivery'],
} as const
type Feature = keyof typeof featureSlides
const modelSlides = ['workflow', 'notes']
const selectedFeature = ref<Feature>('project')
const slideIndex = ref(0)
const slides = computed(() => {
  if (step.value === 'model') return modelSlides
  if (step.value === 'im') return featureSlides.im
  if (step.value === 'features') return featureSlides[selectedFeature.value]
  return []
})
const clip = computed(() => slides.value[slideIndex.value])
const hasTitleBar = computed(() => ['notes','calendar','feedback','delivery'].includes(clip.value))
const media = computed(() => {
  if (!clip.value) return ''
  const platform = !props.desktop && hasTitleBar.value ? '-web' : ''
  const language = locale.value === 'zh-CN' ? 'zh' : 'en'
  return `/onboarding/${clip.value}${platform}-${language}.webm`
})
const mediaFailed = ref(false)
watch(media, () => { mediaFailed.value = false })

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
] as const

function selectFeature(key: Feature) {
  if (selectedFeature.value === key) return
  slideIndex.value = 0
  selectedFeature.value = key
}

function advanceMedia(event: Event) {
  if ((event.currentTarget as HTMLVideoElement).getAttribute('src') !== media.value) return
  slideIndex.value = (slideIndex.value + 1) % slides.value.length
  if (step.value === 'features' && slideIndex.value === 0) {
    const next = featureItems.findIndex(item => item.key === selectedFeature.value) + 1
    selectedFeature.value = featureItems[next % featureItems.length].key
  }
}

watch([step, () => props.show], () => {
  if (!props.show) return
  selectedFeature.value = 'project'
  slideIndex.value = 0
  mediaFailed.value = false
})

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
  container-type: size;
  pointer-events: none;
}
.onboarding-visual-stage {
  position: absolute;
  top: var(--space-sm);
  left: 50%;
  width: 960px;
  height: 496px;
  transform-origin: top center;
  transform: translateX(-50%) scale(calc(83cqw / 960px));
  border-radius: var(--card-radius);
  mask-image: linear-gradient(to bottom, #000 0%, #000 76%, transparent 100%);
}
.onboarding-visual-stage.is-live {
  top: 50%;
  height: 412px;
  transform-origin: center;
  transform: translate(-50%, -50%) scale(min(calc(94cqw / 960px), calc(96cqh / 412px)));
  clip-path: inset(0 round var(--card-radius));
}
.onboarding-visual-stage.is-live :deep(.theme-preview) {
  border-radius: var(--card-radius);
  box-shadow: none;
}
/* 多窗口演示自带背景和各窗口描边，画布横向铺满弹窗。 */
.onboarding-visual-stage.is-wide {
  top: 0;
  width: 100%;
  height: auto;
  aspect-ratio: 1680 / 720;
  transform: translateX(-50%);
  border-radius: 0;
  mask-image: linear-gradient(to bottom, #000 76%, transparent 96%);
}
.onboarding-visual-stage video {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  display: block;
  object-fit: contain;
}
.onboarding-visual-stage:not(.is-live, .is-wide)::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 1.25px var(--border-strong);
}
.window-buttons { position: absolute; inset: 0; }
.traffic-lights { position: absolute; top: 14px; left: 14px; display: flex; gap: 6px; }
.traffic-lights i { width: 10px; height: 10px; border-radius: 50%; background: #ff5f57; }
.traffic-lights i:nth-child(2) { background: #febc2e; }
.traffic-lights i:last-child { background: #28c840; }
.window-actions { position: absolute; top: 10px; right: 14px; font-size: var(--font-size-sm); }
video + .window-buttons { color: #555; }
.onboarding-step-fade-enter-active,
.onboarding-step-fade-leave-active {
  transition: opacity var(--motion-media-crossfade) var(--motion-ease-standard);
}
@media (prefers-reduced-motion: reduce) {
  .onboarding-step-fade-enter-active, .onboarding-step-fade-leave-active { transition: none; }
}
.onboarding-step-fade-enter-from,
.onboarding-step-fade-leave-to {
  opacity: 0;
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
  background: var(--content-primary);
  opacity: .24;
  transition:
    width var(--motion-hover-control) var(--motion-ease-standard),
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    opacity var(--motion-hover-control) var(--motion-ease-standard);
}
.onboarding-progress span.done { opacity: .54; }
.onboarding-progress span.active { width: 34px; opacity: 1; }

@media (max-width: 720px) {
  .onboarding-step { grid-template-rows: 318px minmax(0, 1fr); }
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
