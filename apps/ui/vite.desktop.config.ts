import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import base from './vite.config.ts'
import { desktopCorePreview } from '../desktop/scripts/dev/vite-core-preview.ts'

const __dirname = import.meta.dirname

// 本地共享模块随源码更新，避免浏览器继续加载旧的预构建导出。
const desktopSourceEntries = {
  '@gugu/desktop-contracts/file-preview': 'desktop-contracts/src/file-preview.ts',
  '@gugu/core/contracts': 'core/src/contracts/index.ts',
  '@gugu/core/desktop': 'core/src/contracts/desktop.ts',
  '@gugu/core/agent/shell-activity': 'core/src/agent/shell-activity.ts',
  '@gugu/core/agent/tool-result-format': 'core/src/agent/providers/tool-result-format.ts',
  '@gugu/core/agent/chat-sse': 'core/src/agent/chat-sse.ts',
  '@gugu/core/agent/commands/menu': 'core/src/agent/commands/menu.ts',
  '@gugu/core/im/user-bots': 'core/src/im/user-bots.ts',
  '@gugu/email/contracts': 'email/src/contracts.ts',
  '@gugu/core/preferences/text-upload': 'core/src/preferences/text-upload.ts',
  '@gugu/database/version': 'database/src/version.ts',
}
const desktopSourceIds = Object.keys(desktopSourceEntries)
const desktopSourceAliases = Object.entries(desktopSourceEntries).map(([id, path]) => ({
  find: new RegExp(`^${id}$`),
  replacement: resolve(__dirname, '../../packages', path),
}))

export default defineConfig(({ command }) => ({
  ...base,
  base: './',
  cacheDir: 'node_modules/.vite-desktop',
  optimizeDeps: {
    ...base.optimizeDeps,
    include: (base.optimizeDeps?.include ?? []).filter(name => !desktopSourceIds.includes(name)),
    exclude: [...(base.optimizeDeps?.exclude ?? []), ...desktopSourceIds],
  },
  resolve: {
    ...base.resolve,
    alias: [
      ...(command === 'serve' ? desktopSourceAliases : []),
      ...(base.resolve?.alias ?? []),
    ],
    dedupe: [...(base.resolve?.dedupe ?? []), 'vue-router', 'vue-i18n', 'pinia', '@arco-design/web-vue'],
  },
  plugins: [
    ...(base.plugins ?? []),
    {
      name: 'desktop-design-preview',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if ((req.method === 'GET' || req.method === 'HEAD') && /^\/design\/?(?:\?|$)/.test(req.url ?? ''))
            req.url = req.url?.replace(/^\/design\/?/, '/desktop.html')
          next()
        })
      },
    },
    desktopCorePreview(resolve(__dirname, '../desktop')),
    {
      name: 'desktop-vite-preview-csp',
      apply: 'serve',
      transformIndexHtml(html, { server }) {
        const address = server?.httpServer?.address()
        const port = (address && typeof address !== 'string' ? address.port : undefined) ?? server?.config.server.port
        if (!port) return html
        // Electron 开发预览只开放当前本地 Vite 端口的预览入口和热更新连接。
        return html.replace('frame-src gugu-desktop://app/html-preview.html', `frame-src http://127.0.0.1:${port}/html-preview.html http://localhost:${port}/html-preview.html`)
          .replace(/connect-src ([^;]+);/u, (_directive, sources) =>
            `connect-src ${sources} ws://127.0.0.1:${port} ws://localhost:${port};`)
      },
    },
  ],
  build: {
    ...base.build,
    outDir: 'dist-desktop',
    rollupOptions: {
      ...base.build?.rollupOptions,
      input: { desktop: resolve(__dirname, 'desktop.html') },
    },
  },
}))
