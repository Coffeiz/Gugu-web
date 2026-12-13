<template>
  <div class="nf-page">
    <div class="nf-card">
      <div class="nf-code">404</div>
      <div class="nf-title">{{ t('notFound.title') }}</div>
      <p class="nf-desc">{{ t('notFound.description') }}<br>{{ t('notFound.descriptionHint') }}</p>

      <div class="nf-actions">
        <ActionButton variant="primary" fit @click="goHome">{{ t('notFound.home') }}</ActionButton>
        <ActionButton variant="secondary" fit @click="goBack">{{ t('notFound.back') }}</ActionButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import ActionButton from '@/components/common/controls/ActionButton.vue'

const router = useRouter()
const { t } = useI18n()
const goHome = () => router.push('/')
const goBack = () => (window.history.length > 1 ? router.back() : router.push('/'))
</script>

<style scoped>
/* 页面底色走语义令牌 --surface-page，不铺渐变、不加角落光晕：
   暗色下角落径向层会把整块背景切成两个点状泛光（认证页已在 adoption/public-pages.css 关掉），
   404 页保持同一套平整底色。 */
.nf-page {
  min-height: 100vh;
  padding: var(--space-lg);
  display: flex; align-items: center; justify-content: center;
  background: var(--surface-page);
  font-family: var(--font-sans);
}

/* 卡片沿用认证卡片的令牌组合：玻璃面 + 强描边 + 窗口级投影 + 顶部 1px 内高光。 */
.nf-card {
  width: 420px; max-width: 100%;
  text-align: center;
  background: var(--surface-glass);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  padding: 40px 36px;
  box-shadow: var(--elevation-window), inset 0 1px 0 var(--border-highlight);
}

/* 404 用动作色纯色填充，不用 background-clip:text：裁字后文字不可选、无法降级，
   而各配色现在都是单色，裁字带不来渐变收益。 */
.nf-code {
  font-size: 84px; font-weight: 800; line-height: 1; letter-spacing: 0.02em;
  color: var(--action-primary);
  margin-bottom: 14px;
}
.nf-title { font-size: 19px; font-weight: 700; color: var(--content-primary); margin-bottom: 10px; }
.nf-desc { font-size: 13.5px; line-height: 1.7; color: var(--content-secondary); margin: 0 0 26px; }

.nf-actions { display: flex; gap: var(--space-sm); justify-content: center; flex-wrap: wrap; }
</style>
