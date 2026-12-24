import { startConsoleBanner } from '@/utils/consoleBanner'
import { chatFab } from './chat-fab/bridge'
import { activeDesktopSecondaryBoot, notifyDesktopWindowPainted } from './windowPresentation'

startConsoleBanner('Desktop')

function showBootFailure() {
  const root = document.querySelector('#app')
  if (!root?.querySelector('.desktop-boot-shell')) return
  const boot = activeDesktopSecondaryBoot()
  const feedback = boot?.querySelector('[data-boot-feedback]')
  const panel = document.createElement('div')
  panel.className = 'desktop-boot-shell'
  const content = document.createElement('div')
  const message = document.createElement('p')
  message.setAttribute('role', 'alert')
  message.textContent = boot?.dataset.bootError ?? '咕咕启动未完成，请重试。'
  const retry = document.createElement('button')
  retry.textContent = '重新加载'
  retry.addEventListener('click', () => location.reload())
  content.append(message, retry)
  if (feedback) {
    boot?.querySelector('[role="status"]')?.remove()
    feedback.replaceChildren(content)
    notifyDesktopWindowPainted()
    return
  }
  panel.append(content)
  root.replaceChildren(panel)
  notifyDesktopWindowPainted()
}

function applyBootTheme() {
  try {
    const preference = localStorage.getItem('gugu-theme')
    const theme = preference === 'dark' || preference === 'light'
      ? preference
      : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  } catch { /* 本地存储不可用时沿用系统 color-scheme。 */ }
}

// 独立窗口的启动壳已可绘制时即可开窗，数据请求和 Vue 挂载在窗口内继续。
applyBootTheme()
if (activeDesktopSecondaryBoot()) notifyDesktopWindowPainted()
if (/Windows/i.test(navigator.userAgent)) document.getElementById('preview-boot')?.classList.add('fpw-native-windows')

const timeout = window.setTimeout(showBootFailure, 20_000)
const nativeFab = chatFab && new URLSearchParams(location.search).get('chatFab') === '1'
if (nativeFab) document.documentElement.dataset.desktopChatFab = 'true'
const mount = nativeFab
  ? import('./chat-fab/mount').then(({ mountDesktopChatFab }) => mountDesktopChatFab())
  : import('./main').then(({ mountDesktop }) => mountDesktop())
void mount
  .catch(showBootFailure)
  .finally(() => window.clearTimeout(timeout))
