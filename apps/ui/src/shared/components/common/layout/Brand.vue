<template>
  <div class="brand" :class="`brand--${variant}`">
    <span v-if="variant === 'auth'" class="brand-mark" aria-hidden="true" />
    <div class="brand-content">
      <span
        :class="variant === 'auth' ? 'brand-login' : 'brand-wordmark-mask'"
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
.brand-login,
.brand-wordmark-mask {
  display: block;
  flex-shrink: 0;
}

.brand-mark {
  background: url('/brand/bird-colored.svg') center / contain no-repeat;
}

.brand-login {
  background: url('/brand/wordmark-login.svg') center / contain no-repeat;
}

:root[data-theme='dark'] .brand--auth {
  .brand-mark {
    background-image: url('/brand/favicon-dark.svg');
  }

  .brand-login {
    background-image: url('/brand/wordmark-login.svg#dark');
  }
}

.brand-wordmark-mask {
  background: var(--brand-logo-color);
  -webkit-mask: url('/brand/wordmark.svg') center / contain no-repeat;
  mask: url('/brand/wordmark.svg') center / contain no-repeat;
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
  gap: var(--space-sm);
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

.brand--auth .brand-login {
  width: 158px;
  height: 80px;
}

.brand--sidebar {
  justify-content: center;
  gap: 4px;
  padding: 0 8px;
  margin-bottom: 10px;
}

.brand--sidebar .brand-wordmark-mask {
  width: 56px;
  height: 30px;
}

.brand--admin {
  justify-content: center;
  padding-block: var(--space-xs) var(--space-md);
}

.brand--admin .brand-wordmark-mask {
  width: 42px;
  height: 23px;
}
</style>
