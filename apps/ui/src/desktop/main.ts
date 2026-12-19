import { legalDocuments } from '../shared/legal'
import { projectWindowBridge } from './projects/projectWindowBridge'
import { installChatRuntime } from './chatRuntime'
import { selectionDraftEvent, type SelectionDraft } from '@/components/common/selection/selectionDraft'
import { installMailLinks, openMailComposer, openMailDraftKey } from '@/api/mailLinks'
import { installOverlayScrollbars } from '@/utils/overlayScrollbars'
import { searchAccessKey } from '@/services/searchAccess'
import { desktopSearchAccess } from './search/access'
import { localPreferencesAccessKey } from '@/services/localPreferencesAccess'
import { desktopPreferencesAccess } from './account/preferencesAccess'
import { requestDesktopTerminal } from './bridge/bridge'
import { localDirectoriesKey, localPtyAccessKey } from '@/views/Terminals/localPtyAccess'
import { createDesktopPtyTransport } from './terminals/ptyTransport'
import { mailAccessKey } from '@/api/mail'
import { desktopMailAccess } from './mail/access'
import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ArcoVue from '@arco-design/web-vue'
import '@arco-design/web-vue/dist/arco.css'
import '@/assets/styles/global.css'
import { previewWindowBridge } from './files/previewWindowBridge'
import { desktopCalendarSyncAccess, desktopMcpApi } from './resources/transport'
import { calendarSyncAccessKey } from '@/services/calendarSyncAccess'
import { mcpAccessKey } from '@/services/resourceAccess'
import { i18n } from '@/i18n'
import { setupInteractionRuntime } from '@/interaction/runtime/setup'
import { initializeDesktopTheme } from '@/composables/core/useTheme'
import { chatFabHost } from './chat-fab/bridge'
import { installEnterDirective } from '@/directives/enter'

initializeDesktopTheme()
setupInteractionRuntime()
const query = new URLSearchParams(location.search)
const nativeChatPanel = chatFabHost && query.get('chatFabPanel') === '1'
const nativePreview = previewWindowBridge && query.get('filePreview') === '1'
const projectId = Number(query.get('projectWindow'))
const nativeProject = projectWindowBridge && Number.isSafeInteger(projectId) && projectId > 0

export async function mountDesktop() {
  if (import.meta.env.DEV && /^\/design\/?$/.test(location.pathname)) {
    const [{ default: DesignPage }, { default: ConfirmDialog }, { default: AppToast }] = await Promise.all([
      import('@/views/Design/index.vue'),
      import('@/components/common/overlays/ConfirmDialog.vue'),
      import('@/components/common/feedback/AppToast.vue'),
    ])
    const app = createApp({ render: () => [h(DesignPage), h(ConfirmDialog, { teleportTo: 'body' }), h(AppToast)] })
    installEnterDirective(app)
    app.use(createPinia()).use(i18n).use(ArcoVue).mount('#app')
    installOverlayScrollbars()
    return
  }
  if (nativeChatPanel) document.documentElement.dataset.desktopChatPanel = 'true'
  const app = nativeChatPanel
    ? createApp((await import('./shell/components/DesktopGuguChat.vue')).default, { standalone: true })
    : nativePreview
    ? createApp((await import('./files/DesktopPreviewWindow.vue')).default)
    : nativeProject
    ? createApp((await import('./projects/ProjectWindow.vue')).default, { projectId })
    : createApp((await import('./shell/index.vue')).default)

  const pinia = createPinia()
  installChatRuntime(app, pinia)
  app.provide('gugu-legal', legalDocuments)
  app.provide(calendarSyncAccessKey, desktopCalendarSyncAccess)
  app.provide(searchAccessKey, desktopSearchAccess)
  app.provide(mailAccessKey, desktopMailAccess)
  if (nativeChatPanel) app.provide(openMailDraftKey, draft => {
    void chatFabHost.openMainReference('mail-draft', JSON.stringify(draft))
  })
  app.provide(localPreferencesAccessKey, desktopPreferencesAccess)
  if ('guguDesktop' in window) {
    app.provide(localPtyAccessKey, createDesktopPtyTransport)
    app.provide(localDirectoriesKey, async () => {
      const { directories } = await requestDesktopTerminal({ action: 'directories' })
      if (!directories) throw new Error('终端目录不可用')
      return directories
    })
  }
  app.provide(mcpAccessKey, {
    api: desktopMcpApi, httpOnly: true, configureWithChat: false, refreshMissingStatuses: false,
  })
  installEnterDirective(app)
  if (chatFabHost && !nativeChatPanel) window.addEventListener(selectionDraftEvent, event => {
    event.stopImmediatePropagation()
    const { reference, ...selection } = (event as CustomEvent<SelectionDraft>).detail
    chatFabHost.dropReferences([reference], selection)
  }, true)
  const router = createDesktopRouter()
  app.use(pinia).use(i18n).use(ArcoVue).use(router).mount(nativeProject ? '#project-app' : nativePreview ? '#preview-app' : '#app')
  if (nativeChatPanel) installMailLinks(to => chatFabHost.openMainReference('mail', to))
  else if (!nativePreview && !nativeProject) installMailLinks(to => openMailComposer(router, to))
  installOverlayScrollbars()
}

function createDesktopRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      // 普通页面由桌面壳层渲染；笔记和画布在路由提交前解析异步组件。
      { path: '/', name: 'home', components: {} },
      ...(import.meta.env.DEV ? [{ path: '/dev', name: 'dev-workbench', components: {} }] : []),
      ...['projects', 'calendar', 'schedules', 'files', 'terminals', 'skills', 'mcp', 'mail', 'contacts', 'team', 'notifications']
        .map(section => ({ path: `/${section}`, name: section, components: {} })),
      { path: '/notes', name: 'notes', component: () => import('@/views/Mind/NotesThreePaneView.vue') },
      { path: '/canvases', name: 'canvases', component: () => import('@/views/Mind/CanvasView.vue') },
      { path: '/mind/notes', redirect: to => ({ path: '/notes', query: to.query, hash: to.hash }) },
      { path: '/mind/canvases', redirect: to => ({ path: '/canvases', query: to.query, hash: to.hash }) },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })
}
