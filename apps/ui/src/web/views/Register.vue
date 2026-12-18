<template>
  <div class="auth-page">
    <div class="bg-glow glow-1" />
    <div class="bg-glow glow-2" />

    <div class="auth-card">
      <AuthBrand />

      <form @submit.prevent="handleRegister" novalidate>
        <div class="field">
          <label>{{ t('auth.username') }}</label>
          <input v-model="form.username" type="text" :placeholder="t('auth.usernameRule')"
            autocomplete="username" :disabled="loading" />
        </div>

        <div class="field">
          <label>{{ t('auth.email') }}</label>
          <input v-model="form.email" type="email" placeholder="your@email.com"
            autocomplete="email" :disabled="loading" />
        </div>
        <div v-if="registrationVerificationEnabled" class="field">
          <label>{{ t('auth.registrationCode') }}</label>
          <div class="code-field-row">
            <input v-model="form.verificationCode" type="text" inputmode="numeric" maxlength="6"
              autocomplete="one-time-code" :placeholder="t('auth.registrationCodePlaceholder')"
              :disabled="loading" />
            <ActionButton variant="secondary" fit :disabled="loading || codeSending || codeCountdown > 0"
              @click="sendRegistrationCode">
              {{ codeSending ? t('auth.registrationCodeSending') : codeCountdown > 0
                ? t('auth.resendAfter', { seconds: codeCountdown }) : t('auth.sendRegistrationCode') }}
            </ActionButton>
          </div>
          <p class="field-hint">{{ t('auth.registrationCodeHint') }}</p>
        </div>
        <div class="field">
          <label>{{ t('auth.password') }}</label>
          <input v-model="form.password" type="password" :placeholder="t('auth.passwordRule')"
            autocomplete="new-password" :disabled="loading" />
        </div>
        <div class="field">
          <label>{{ t('auth.confirmPassword') }}</label>
          <input v-model="form.confirmPassword" type="password" :placeholder="t('auth.confirmPassword')"
            autocomplete="new-password" :disabled="loading" />
        </div>

        <div v-if="error" class="error-msg">{{ error }}</div>
        <div v-if="notice" class="success-msg">{{ notice }}</div>
        <div v-if="configError" class="error-msg">{{ t('auth.registrationConfigFailed') }}</div>

        <div class="register-options">
          <Checkbox v-model="accepted" class="agreement" :disabled="loading">
            <LegalLinks inline />
          </Checkbox>
          <Checkbox v-model="form.emailSubscribed" :disabled="loading">
            {{ t('subscriptionUi.preferenceLabel') }}
          </Checkbox>
        </div>
        <button type="submit" class="btn-primary" :disabled="loading || configLoading || configError || !accepted">
          <span>{{ loading ? t('auth.registering') : t('auth.register') }}</span>
        </button>
      </form>

      <div class="card-footer">
        {{ t('auth.hasAccount') }}
        <router-link to="/login">{{ t('auth.loginNow') }}</router-link>
      </div>
    </div>

    <AuthPageFooter />
  </div>
</template>

<script setup lang="ts">
import LegalLinks from '@/components/common/auth/LegalLinks.vue'
import { inject, onBeforeUnmount, onMounted, ref, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AuthBrand from '@/components/common/auth/AuthBrand.vue'
import AuthPageFooter from '@/components/common/auth/AuthPageFooter.vue'
import Checkbox from '@/components/common/controls/Checkbox.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { authApi } from '@/api/auth'
import { fetchSiteConfig } from '@/services/api'
import { useI18n } from 'vue-i18n'
import { getRegistrationValidationError } from '@/utils/registrationValidation'

const registerAdapter = inject<((username: string, email: string, password: string, emailSubscribed: boolean, verificationCode?: string) => Promise<void>) | null>('gugu-register-adapter', null)
const router  = useRouter()
const auth    = useAuthStore()
const form    = reactive({ username: '', email: '', password: '', confirmPassword: '', verificationCode: '', emailSubscribed: false })
const loading      = ref(false)
const error        = ref('')
const notice       = ref('')
const codeSending  = ref(false)
const codeCountdown = ref(0)
const registrationVerificationEnabled = ref(false)
const accepted = ref(false)
const configLoading = ref(true)
const configError = ref(false)
let countdownTimer: ReturnType<typeof setInterval> | undefined
const { t } = useI18n()

async function loadRegistrationConfig() {
  try {
    registrationVerificationEnabled.value = (await fetchSiteConfig()).registrationVerificationEnabled === true
  } catch {
    configError.value = true
  } finally {
    configLoading.value = false
  }
}

async function sendRegistrationCode() {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    error.value = t('auth.invalidEmail')
    return
  }
  codeSending.value = true
  error.value = ''
  notice.value = ''
  try {
    await authApi.sendRegistrationCode(form.email.trim())
    notice.value = t('auth.registrationCodeSent')
    codeCountdown.value = 60
    countdownTimer = setInterval(() => {
      codeCountdown.value = Math.max(0, codeCountdown.value - 1)
      if (!codeCountdown.value && countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = undefined
      }
    }, 1000)
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('auth.operationFailed')
  } finally {
    codeSending.value = false
  }
}

async function handleRegister() {
  if (!accepted.value || configLoading.value || configError.value) return
  if (registrationVerificationEnabled.value && !/^\d{6}$/.test(form.verificationCode)) {
    error.value = t('auth.registrationCodeRequired')
    return
  }
  const validationError = getRegistrationValidationError(form)
  if (validationError) { error.value = t(`auth.${validationError}`); return }
  loading.value = true; error.value = ''
  try {
    if (registerAdapter) await registerAdapter(form.username.trim(), form.email.trim(), form.password, form.emailSubscribed, form.verificationCode || undefined)
    else await auth.register(form.username, form.email, form.password, form.emailSubscribed, form.verificationCode || undefined)
    router.push('/')
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('auth.operationFailed')
  } finally {
    loading.value = false
  }
}

onMounted(() => { void loadRegistrationConfig() })
onBeforeUnmount(() => { if (countdownTimer) clearInterval(countdownTimer) })
</script>

<style scoped>
.auth-page {
  min-height: 100vh;
  background: var(--bg-gradient, linear-gradient(160deg, #e8e9ee 0%, #d8dae4 35%, #bfc4d2 65%, #9aa2b8 100%));
  display: flex; align-items: center; justify-content: center;
  font-family: var(--font-sans); position: relative; overflow: hidden;
}

.bg-glow {
  position: absolute; border-radius: 50%; pointer-events: none; filter: blur(80px);
}
.glow-1 {
  width: 500px; height: 500px; top: -120px; left: -100px;
  background: radial-gradient(circle, color-mix(in srgb, var(--action-primary) 18%, transparent) 0%, transparent 65%);
}
.glow-2 {
  width: 380px; height: 380px; bottom: -100px; right: -80px;
  background: radial-gradient(circle, rgba(196,175,200,0.14) 0%, transparent 65%);
}

.auth-card {
  width: 380px; position: relative; z-index: 1;
  background: rgba(255,255,255,0.56);
  border: 1px solid rgba(255,255,255,0.76);
  border-radius: 20px; padding: 28px 32px 32px;
  box-shadow:
    0 20px 60px rgba(80,90,110,0.12),
    inset 0 1px 0 rgba(255,255,255,0.95),
    inset 1px 0 0 rgba(255,255,255,0.55);
}

.field { margin-bottom: 14px; }
.field label {
  display: block; font-size: 11px; font-weight: 600; color: #8a8fa8;
  text-transform: uppercase; letter-spacing: 0.07em; margin-bottom: 7px;
}
.field input {
  width: 100%; padding: 10px 14px;
  background: rgba(255,255,255,0.7); border: 1px solid rgba(255,255,255,0.76);
  border-radius: 10px; font-size: 14px; color: #1e2028;
  font-family: var(--font-sans); outline: none;
  /* 基础态带一层零尺寸透明外阴影占位：与聚焦态的 ring+inset 两层结构逐层对齐，
     否则 inset/非 inset 混排会让 box-shadow 整体退化为离散插值，泛光瞬间出现。 */
  box-shadow: 0 0 0 0 transparent, inset 0 1px 3px rgba(80,90,110,0.06);
  transition: border-color 0.15s, box-shadow 0.15s;
}
.field input:focus {
  border-color: var(--input-border-focus);
}

.field input:disabled { opacity: 0.5; }

.code-field-row { display: flex; align-items: center; gap: 8px; }
.code-field-row input { min-width: 0; flex: 1; }
.field-hint { margin: 6px 0 0; color: var(--content-tertiary); font-size: 11px; line-height: 1.5; }
.success-msg {
  font-size: 12px; color: var(--status-success); margin-bottom: 12px;
  padding: 8px 12px; border-radius: 9px; background: var(--status-success-bg);
  border: 1px solid color-mix(in srgb, var(--status-success) 18%, transparent);
}

.register-options { display: grid; gap: var(--space-sm, 8px); margin-block: 12px; color: var(--text-secondary); font-size: 13px; }
.register-options :deep(.app-checkbox__label) { display: block; line-height: 1.5; }

.error-msg {
  font-size: 12px; color: #c05050; margin-bottom: 12px;
  padding: 8px 12px; border-radius: 9px;
  background: rgba(200,80,80,0.08); border: 1px solid rgba(200,80,80,0.15);
}

.btn-primary {
  width: 100%; padding: 11px; margin-top: 4px;
  background: var(--action-primary-bg);
  border: none; border-radius: 11px;
  font-size: 14px; font-weight: 600; color: white;
  cursor: pointer;
  position: relative; isolation: isolate; overflow: hidden;
  transition: box-shadow var(--motion-hover-control) var(--motion-ease-standard),
    opacity var(--motion-hover-control) var(--motion-ease-standard);
  box-shadow: none;
}
.btn-primary::before {
  content: ''; position: absolute; inset: 0; z-index: 0;
  border-radius: inherit; background: var(--action-primary-bg-hover);
  opacity: 0;
  transition: opacity var(--motion-hover-control) var(--motion-ease-standard);
}
.btn-primary > span { position: relative; z-index: 1; }
.btn-primary:hover:not(:disabled) { background: var(--action-primary-bg); opacity: 1; }
.btn-primary:hover:not(:disabled)::before { opacity: 1; }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }

.ack-row {
  align-items: center;
  margin-bottom: 12px;
}
.ack-label {
  font-size: 12px; color: var(--content-secondary); line-height: 16px;
}

.card-footer {
  margin-top: 22px; text-align: center;
  font-size: 13px; color: #8a8fa8;
}
.card-footer a { color: var(--action-primary); font-weight: 600; text-decoration: none; }
.card-footer a:hover { text-decoration: underline; }
</style>
