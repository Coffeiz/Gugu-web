<template>
  <div class="brand" :class="`brand--${variant}`">
    <div v-if="variant === 'auth'" class="brand-mark" aria-hidden="true">
      <span class="brand-mark-mask" />
    </div>
    <div class="brand-content">
      <span
        class="brand-wordmark-mask"
        :class="{ 'brand-wordmark-mask--auth': variant === 'auth' }"
        role="img"
        :aria-label="t('chatUi.gugu')"
      />
      <span v-if="subtitle" class="brand-subtitle">{{ subtitle }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

withDefaults(defineProps<{
  variant?: 'auth' | 'sidebar' | 'admin'
  subtitle?: string
}>(), {
  variant: 'sidebar',
})
</script>

<style scoped>
.brand {
  display: flex;
  align-items: center;
  color: var(--brand-logo-color);
}

.brand-mark,
.brand-wordmark,
.brand-mark-mask,
.brand-wordmark-mask {
  display: block;
  flex-shrink: 0;
  object-fit: contain;
}

.brand-mark-mask,
.brand-wordmark-mask {
  background: var(--brand-logo-color);
  -webkit-mask-mode: alpha;
  -webkit-mask-position: center;
  -webkit-mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-mode: alpha;
  mask-position: center;
  mask-repeat: no-repeat;
  mask-size: contain;
}

.brand-mark-mask {
  width: 100%;
  height: 100%;
  -webkit-mask-image: url('../../../../../public/brand/bird-solid.svg');
  mask-image: url('../../../../../public/brand/bird-solid.svg');
}

.brand-wordmark-mask {
  width: 100%;
  height: 100%;
  -webkit-mask-image: url('../../../../../public/brand/wordmark.svg');
  mask-image: url('../../../../../public/brand/wordmark.svg');
}

.brand-wordmark-mask--auth {
  -webkit-mask-image: url('../../../../../public/brand/wordmark-login.svg');
  mask-image: url('../../../../../public/brand/wordmark-login.svg');
}

.brand-content {
  display: flex;
  flex-direction: column;
  line-height: 1;
}

.brand-subtitle {
  color: var(--content-muted);
  font-size: var(--font-size-xs);
  margin-top: 4px;
}

.brand--auth {
  position: relative;
  justify-content: center;
  margin-bottom: 18px;
}

.brand--auth::before {
  content: '';
  position: absolute;
  inset: 18% 4%;
  z-index: 0;
  border-radius: 50%;
  background: linear-gradient(135deg,
    color-mix(in srgb, var(--action-primary) 32%, transparent),
    color-mix(in srgb, var(--action-secondary) 28%, transparent));
  filter: blur(22px);
  opacity: 0.8;
}

.brand--auth .brand-mark,
.brand--auth .brand-content {
  position: relative;
  z-index: 1;
}

.brand--auth .brand-mark {
  width: 68px;
  height: 68px;
}

.brand--auth .brand-content {
  width: 158px;
  height: 80px;
  justify-content: center;
}

.brand--auth .brand-wordmark-mask {
  width: 158px;
  height: 80px;
}

.brand--sidebar {
  justify-content: center;
  gap: 4px;
  padding: 0 8px;
  margin-bottom: 10px;
}

.brand--sidebar .brand-wordmark,
.brand--sidebar .brand-wordmark-mask {
  width: 56px;
  height: 30px;
}

.brand--admin {
  justify-content: center;
  padding-block: var(--space-xs) var(--space-md);
}

.brand--admin .brand-wordmark,
.brand--admin .brand-wordmark-mask {
  width: 42px;
  height: 23px;
}
</style>
