<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'

defineProps({ canLogout: Boolean, disabled: Boolean, loggingOut: Boolean })
defineEmits<{ logout: [] }>()
const { t } = useI18n()
</script>

<template>
  <div v-if="canLogout" class="pm-nav-footer">
    <button type="button" class="pm-logout" :disabled="disabled" :aria-busy="loggingOut || undefined" @click="$emit('logout')">
      <Icon name="user.sign-out" size="sm" tone="inherit" />
      <span>{{ t(loggingOut ? 'layout.loggingOut' : 'layout.logout') }}</span>
    </button>
  </div>
</template>
