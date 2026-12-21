// onboarding 状态的兼容编排入口：读取弹窗引导状态。
import type { Router } from 'vue-router'
import { onboardingApi } from '@/services/api'

import { setOnboardingGuideState } from './useOnboardingGuide'

export { onboardingGuideState, shouldShowOnboarding, updateOnboardingGuide, reopenOnboarding } from './useOnboardingGuide'

export async function runOnboarding(router: Router) {
  void router
  try {
    const response = await onboardingApi.getState() as {
      guide: Parameters<typeof setOnboardingGuideState>[0]
    }
    setOnboardingGuideState(response.guide)
  } catch {
    // 状态读取失败不应阻塞主应用；下次登录或刷新会再次读取。
  }
}
