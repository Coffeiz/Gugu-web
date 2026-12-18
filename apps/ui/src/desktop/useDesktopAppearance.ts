import { onMounted, onUnmounted } from 'vue'
import { usePreferencesStore } from '@/stores/preferences'
import { setUserTimezone } from '@/utils/userTimezone'
import { desktopData } from './bridge/bridge'

export function useDesktopAppearance() {
  const preferences = usePreferencesStore()
  let stopPreferencesChanged: (() => void) | undefined
  let appearanceRevision = 0
  async function refreshAppearance(refreshRemote = false) {
    const revision = ++appearanceRevision
    const appearance = await desktopData.appearance(refreshRemote ? { refreshRemote: true } : undefined)
    if (revision === appearanceRevision) {
      preferences.applyDesktopPreferences(appearance)
      setUserTimezone(appearance.timezone)
    }
    return appearance
  }
  function refreshAppearanceOnFocus() {
    void refreshAppearance(true).catch(() => { /* 下一次事件或回到前台时再读取。 */ })
  }
  onUnmounted(() => {
    appearanceRevision++
    stopPreferencesChanged?.()
    window.removeEventListener('focus', refreshAppearanceOnFocus)
  })

  onMounted(() => {
    window.addEventListener('focus', refreshAppearanceOnFocus)
    stopPreferencesChanged = desktopData.onPreferencesChanged(() => {
      void refreshAppearance().catch(() => { /* 等待下一次偏好更新。 */ })
    })
  })
  return refreshAppearance
}
