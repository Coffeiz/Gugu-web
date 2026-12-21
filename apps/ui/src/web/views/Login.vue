<template>
  <div class="auth-page">
    <AuthBackground />

    <div class="auth-card">
      <AuthBrand />

      <form @submit.prevent="handleLogin">
        <div class="field">
          <label>{{ t('auth.usernameOrEmail') }}</label>
          <input v-model="form.username" type="text" :placeholder="t('auth.usernamePlaceholder')"
            autocomplete="username" :disabled="loading" />
        </div>
        <div class="field">
          <label>{{ t('auth.password') }}</label>
          <input v-model="form.password" type="password" placeholder="••••••••"
            autocomplete="current-password" :disabled="loading" />
        </div>

        <div v-if="passwordResetEnabled" class="forgot-row">
          <router-link to="/forgot-password">{{ t('auth.forgotPassword') }}</router-link>
        </div>

        <div v-if="error" class="error-msg">{{ error }}</div>

        <button type="submit" class="btn-primary" :disabled="loading">
          <span>{{ loading ? t('auth.loggingIn') : t('auth.login') }}</span>
        </button>
      </form>

      <div v-if="!loginAdapter || registrationAvailable" class="card-footer">
        {{ t('auth.noAccount') }}
        <router-link to="/register">{{ t('auth.registerNow') }}</router-link>
      </div>
    </div>

    <AuthPageFooter />
  </div>
</template>

<script setup lang="ts">
import { inject, onMounted, ref, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AuthBrand from '@/components/common/auth/AuthBrand.vue'
import AuthPageFooter from '@/components/common/auth/AuthPageFooter.vue'
import AuthBackground from '@/components/common/auth/AuthBackground.vue'
import { useI18n } from 'vue-i18n'
import { fetchSiteConfig } from '@/services/api'

const loginAdapter = inject<((username: string, password: string) => Promise<void>) | null>('gugu-login-adapter', null)
const registrationAvailable = inject('gugu-registration-available', false)
const router   = useRouter()
const auth     = useAuthStore()
const form     = reactive({ username: '', password: '' })
const loading  = ref(false)
const error    = ref('')
const passwordResetEnabled = ref(false)
const { t } = useI18n()

async function loadPasswordResetAvailability() {
  try {
    passwordResetEnabled.value = (await fetchSiteConfig()).passwordResetEnabled === true
  } catch {
    // 公开配置不可用时保持隐藏，避免展示当前不可用的找回入口。
    passwordResetEnabled.value = false
  }
}

onMounted(() => { if (!loginAdapter) void loadPasswordResetAvailability() })

async function handleLogin() {
  if (!form.username || !form.password) { error.value = t('auth.fillCredentials'); return }
  loading.value = true; error.value = ''
  try {
    if (loginAdapter) await loginAdapter(form.username, form.password)
    else await auth.login(form.username, form.password)
    router.push((router.currentRoute.value.query.redirect as string) ?? '/')
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('auth.operationFailed')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped src="./auth-form.css"></style>
<style scoped>
.forgot-row {
  text-align: right; margin: -4px 0 14px;
}
.forgot-row a {
  font-size: 12px; color: var(--content-secondary); text-decoration: none;
}
.forgot-row a:hover { color: var(--action-primary); }
</style>
