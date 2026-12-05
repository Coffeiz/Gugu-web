import { chatFab } from './chat-fab/bridge'
import { notifyDesktopWindowPainted } from './windowPresentation'

function showBootFailure() {
  const root = document.querySelector('#app')
  if (!root?.querySelector('.desktop-boot-shell')) return
  const projectFeedback = root.querySelector('#project-boot:target #project-boot-feedback')
  const panel = document.createElement('div')
  panel.className = 'desktop-boot-shell'
  const content = document.createElement('div')
  const message = document.createElement('p')
  message.setAttribute('role', 'alert')
  message.textContent = projectFeedback ? '项目窗口启动未完成，请重试。' : '咕咕启动未完成，请重试。'
  const retry = document.createElement('button')
  retry.textContent = '重新加载'
  retry.addEventListener('click', () => location.reload())
  content.append(message, retry)
  if (projectFeedback) {
    root.querySelector('.desktop-project-boot-status')?.remove()
    projectFeedback.replaceChildren(content)
    notifyDesktopWindowPainted()
    return
  }
  panel.append(content)
  root.replaceChildren(panel)
  notifyDesktopWindowPainted()
}

const timeout = window.setTimeout(showBootFailure, 20_000)
const nativeFab = chatFab && new URLSearchParams(location.search).get('chatFab') === '1'
if (nativeFab) document.documentElement.dataset.desktopChatFab = 'true'
const mount = nativeFab
  ? import('./chat-fab/mount').then(({ mountDesktopChatFab }) => mountDesktopChatFab())
  : import('./main').then(({ mountDesktop }) => mountDesktop())
void mount
  .catch(showBootFailure)
  .finally(() => window.clearTimeout(timeout))
