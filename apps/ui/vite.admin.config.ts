import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'
import { uiRelease } from './scripts/ui-release.ts'
import Components from 'unplugin-vue-components/vite'
import AutoImport from 'unplugin-auto-import/vite'

const __dirname = import.meta.dirname

const release = uiRelease()

function adminEntryPlugin(): Plugin {
  return {
    name: 'admin-entry',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = (req.url ?? '').split('?')[0]
        const isViteInternal = url.startsWith('/@') || url.startsWith('/__')
        const isApiRequest   = url.startsWith('/api')
        const hasExtension   = /\.[a-z0-9]+$/i.test(url)
        if (!isViteInternal && !isApiRequest && !hasExtension) {
          req.url = '/admin/index.html'
        }
        next()
      })
    },
  }
}

export default defineConfig({
  define: release.define,
  plugins: [
    release.plugin,
    adminEntryPlugin(),
    vue(),
    Components({ dts: false }),
    AutoImport({
      imports: ['vue', 'vue-router', 'pinia'],
      dts: false,
    }),
  ],
  resolve: {
    alias: { '@': resolve(__dirname, 'src/shared'), '@web': resolve(__dirname, 'src/web'), '@desktop': resolve(__dirname, 'src/desktop') },
  },
  build: {
    outDir: 'dist-admin',
    rollupOptions: { input: { admin: resolve(__dirname, 'admin/index.html') } },
  },
  server: {
    port: 5174,
    host: true,
    // Vite 8 会把该配置内联到 @vite/client；显式关闭可避免留下未替换占位符。
    forwardConsole: false,
    watch: { ignored: ['**/dist/**', '**/dist-admin/**', '**/dist-desktop/**'] },
    open: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:9595',
        changeOrigin: true,
      },
    },
  },
})
