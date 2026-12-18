<template>
  <component
    :is="href ? 'a' : 'button'"
    class="app-action-button"
    :class="[`is-${variant}`, { 'is-fit': fit, 'has-progress': progress !== undefined }]"
    :style="progress === undefined ? undefined : { '--button-progress': Math.min(100, Math.max(0, progress)) + '%' }"
    :disabled="href ? undefined : disabled"
    :type="href ? undefined : type"
    :href="href"
    :target="href ? target : undefined"
    :rel="href ? rel : undefined"
  >
    <span class="app-action-button-content"><slot /></span>
  </component>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  progress?: number
  fit?: boolean
  type?: 'button' | 'submit' | 'reset'
  href?: string
  target?: string
  rel?: string
}>(), {
  variant: 'primary',
  disabled: false,
  fit: false,
  type: 'button',
})
</script>

<style scoped>
.app-action-button {
  box-sizing: border-box;
  width: 64px;
  min-width: 64px;
  height: 34px;
  min-height: 34px;
  flex: 0 0 64px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--radius-xs);
  font: 500 13px/var(--line-height-ui) var(--font-sans);
  white-space: nowrap;
  word-break: keep-all;
  writing-mode: horizontal-tb;
  cursor: pointer;
  filter: none;
  position: relative;
  overflow: hidden;
  transition: border-color var(--motion-hover-control) var(--motion-ease-standard),
    color var(--motion-hover-control) var(--motion-ease-standard),
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    box-shadow var(--motion-hover-card) var(--motion-ease-standard),
    transform var(--motion-hover-control) var(--motion-ease-standard),
    filter var(--motion-hover-control) var(--motion-ease-standard),
    opacity var(--motion-hover-control) ease;
}
.app-action-button[href] { text-decoration: none; }
.app-action-button.is-fit { width: auto; min-width: 0; flex-basis: auto; }
.app-action-button.is-primary {
  border: 1px solid var(--action-primary-border);
  color: var(--action-primary-fg);
  /* 纯色填充：悬停直接换成 hover 色，不走纵向渐变。
     顶部 1px 内高光用 --action-primary-highlight（与站点深色面按钮同档，白 14%），
     悬停规则同样带上它，高光不会随填充切换而消失。 */
  background: var(--action-primary-bg);
  box-shadow: var(--action-primary-highlight), var(--button-shadow-rest);
}
/* hover 不能给按钮本体加 opacity：透明度把页面底色掺进填充，恰好抵消 hover 换色的明暗变化
   （实测亮暗主题下净变化都≈0，肉眼不可见）。按压反馈由 :active 负责。 */
.app-action-button.is-primary:hover:not(:disabled) {
  border-color: var(--action-primary-border-hover);
  background: var(--action-primary-bg-hover);
  box-shadow: var(--action-primary-highlight), var(--button-shadow-hover);
}
.app-action-button-content { position: relative; z-index: 1; display: inline-flex; align-items: center; gap: inherit; }
.app-action-button.is-secondary {
  border: 1px solid var(--action-secondary-border);
  color: var(--content-primary);
  /* 与站点 .btn.ghost 同一套做法：面底色 72% 混透明（通透，不是一块实色面）+ 顶部 1px 内高光。
     站点页面本身是纯白，所以它的 --surface-page 就是白；gugu2.0 页面是灰面（亮色 #e9e9e9），
     沿用 --surface-page 会让按钮和页面同色、显得发暗，因此这里用 --surface-raised
     （亮色约 252、暗色约 53），比页面亮一档。 */
  background: color-mix(in srgb, var(--surface-raised) 72%, transparent);
  box-shadow: inset 0 1px 0 var(--highlight-soft), var(--button-shadow-rest);
}
/* 悬停按站点的做法：背景换成实色面底色、描边加深一档，不用 brightness 滤镜
   （滤镜会把描边和文字一起提亮，边界反而变糊）。 */
.app-action-button.is-secondary:hover:not(:disabled) {
  border-color: var(--action-secondary-border-hover);
  background: var(--surface-raised);
  box-shadow: inset 0 1px 0 var(--highlight-soft), var(--button-shadow-hover);
}
/* 危险操作变体（删除/停用一类）：语义色走 --status-danger，随主题明暗自动取值 */
.app-action-button.is-danger {
  border: 1px solid color-mix(in srgb, var(--status-danger) 35%, transparent);
  color: var(--status-danger);
  background: var(--status-danger-bg);
  box-shadow: var(--button-shadow-rest);
}
.app-action-button.is-danger:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--status-danger) 55%, transparent);
  color: var(--status-danger);
  background: color-mix(in srgb, var(--status-danger) 20%, transparent);
  box-shadow: var(--button-shadow-hover);
}
.app-action-button:active:not(:disabled) { transform: translateY(1px); opacity: .93; }
.app-action-button:disabled { opacity: .5; cursor: default; }
.app-action-button.has-progress:disabled { opacity: 1; }
.app-action-button.has-progress::before {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inline-size: var(--button-progress);
  background: var(--action-soft);
  pointer-events: none;
}
.app-action-button:focus-visible { outline: 2px solid var(--border-focus); outline-offset: 2px; }
</style>
