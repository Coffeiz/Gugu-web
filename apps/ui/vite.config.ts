import type {} from 'vitest/config'
import type { UserConfig } from 'vite'
import { type Plugin, normalizePath } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, readdirSync } from 'node:fs'
import { hostname } from 'node:os'
import { execSync } from 'node:child_process'
import Components from 'unplugin-vue-components/vite'
import AutoImport from 'unplugin-auto-import/vite'
import { ArcoResolver } from 'unplugin-vue-components/resolvers'
import { legacySkillKeys } from '../../packages/core/src/agent/skills/legacy-keys.ts'

const __dirname = import.meta.dirname

// 仅将内置技能的公开名称和描述注入对话卡片，技能正文留在宿主。
const builtinSkillCards = Object.fromEntries([...legacySkillKeys].flatMap(([id, key]) => {
  const metadata = readFileSync(resolve(__dirname, '../../packages/core/resources/skills', `${key}.md`), 'utf8')
    .replace(/\r\n/g, '\n').split(/^---[ \t]*$/m)[1] ?? ''
  const name = /^name:[ \t]*(.+)$/m.exec(metadata)?.[1]?.trim()
  const description = /^description:[ \t]*(.+)$/m.exec(metadata)?.[1]?.trim()
  return name && description ? [[id, { name, description }]] : []
}))

// 发版门版本号：优先 git 短哈希（只在真发版/换提交时变），无 git（如 zip 部署）回退构建时间戳（每次构建必变）
const APP_VER = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim() } catch { return String(Date.now()) }
})()

// 语义化发布版本（package.json version，如 1.0.4）与构建时间，供控制台横幅与 version.json
const APP_RELEASE = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version
const APP_BUILT_AT = new Date().toLocaleDateString('sv') // 本地日期 YYYY-MM-DD（toISOString 会按 UTC 差一天）

// Runtime 包版本：与实际执行的代码来源保持一致——VITE_USE_LOCAL_RUNTIME=1 时
// 代码走 sibling 仓库 alias，版本也必须读 sibling；否则读 npm 安装目录。
// （此前固定 npm 优先，本地联调时 node_modules 里装着旧包就会显示错版本。）
const RUNTIME_VER = (() => {
  const npmPackage = resolve(__dirname, 'node_modules/gugu-interaction-runtime/package.json')
  const siblingPackage = resolve(__dirname, '../../../gugu-interaction-runtime/package.json')
  const candidates = process.env.VITE_USE_LOCAL_RUNTIME === '1'
    ? [siblingPackage, npmPackage]
    : [npmPackage]
  for (const p of candidates) {
    try { return JSON.parse(readFileSync(p, 'utf8')).version } catch { /* 下一个路径 */ }
  }
  return ''
})()

// 生成真实 /version.json（此前不存在，SPA fallback 会把请求兜成 index.html，线上无法探测版本）
const versionJsonPlugin: Plugin = {
  name: 'gugu-version-json',
  // closeBundle：产物已写盘后再补 version.json（buildEnd 阶段 dist 还没落盘）
  closeBundle() {
    mkdirSync(resolve(__dirname, 'dist'), { recursive: true })
    writeFileSync(resolve(__dirname, 'dist/version.json'), versionPayload())
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if ((req.url || '').split('?')[0] !== '/version.json') return next()
      res.setHeader('content-type', 'application/json')
      res.end(versionPayload())
    })
  },
}
function versionPayload() {
  return JSON.stringify({
    version: APP_RELEASE, commit: APP_VER, built: APP_BUILT_AT,
    runtime: RUNTIME_VER || null,
  })
}

// 开发目录含非 ASCII 字符时，Vite 生成的部分绝对文件 URL 返回 404。
const devSourceEntries: Record<string, string> = {
  '@arco-design/web-vue/dist/arco.css': 'node_modules/@arco-design/web-vue/dist/arco.css',
  'xterm/css/xterm.css': 'node_modules/xterm/css/xterm.css',
  '@gugu/charts/theme': 'node_modules/@gugu/charts/src/theme.ts',
  '@gugu/charts/diagram-source': 'node_modules/@gugu/charts/src/diagram-source.ts',
  '@gugu/charts/svg-style': 'node_modules/@gugu/charts/src/svg-style.ts',
  '@gugu/core/agent/sessions/tool-labels': 'node_modules/@gugu/core/src/agent/sessions/tool-labels.ts',
}
const devCoreSource = normalizePath(resolve(__dirname, 'node_modules/@gugu/core/src'))
// workspace 包（packages/*）在 node_modules/@gugu 下是软链，源码改动要能热更新。
function workspacePackageSources() {
  const scope = resolve(__dirname, 'node_modules/@gugu')
  if (!existsSync(scope)) return []
  const entries = []
  for (const name of readdirSync(scope)) {
    const src = resolve(scope, name, 'src')
    if (!existsSync(src)) continue
    entries.push({ real: realpathSync(src), id: normalizePath(src) })
  }
  return entries
}

function workspaceModuleId(dirs: ReturnType<typeof workspacePackageSources>, file: string) {
  for (const entry of dirs) {
    if (file === entry.real || file.startsWith(`${entry.real}/`))
      return entry.id + file.slice(entry.real.length)
  }
  return undefined
}

const devSourceUrls: Plugin = {
  name: 'gugu-dev-source-urls',
  apply: 'serve',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (Object.hasOwn(devSourceEntries, id)) return resolve(__dirname, devSourceEntries[id])
    if (!id.startsWith('.') || !importer) return
    const sourceRoot = normalizePath(realpathSync(devCoreSource))
    if (!importer.startsWith(`${devCoreSource}/`) && !importer.startsWith(`${sourceRoot}/`)) return
    const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
    // 相对导入也沿用 workspace 链接，避免 Vite 生成含中文目录的 /@fs/ URL。
    if (resolved?.id.startsWith(`${sourceRoot}/`)) {
      return { ...resolved, id: devCoreSource + resolved.id.slice(sourceRoot.length) }
    }
  },
  configureServer(server) {
    // 保留无中文的模块 URL，同时监听 workspace 源文件。node_modules 下的链接不会触发热更新。
    // workspace 包在 node_modules/@gugu 下是软链：文件监听报告真实路径，模块图里记的是软链路径，
    // 两边对不上就触发不了热更新。这里建立「真实路径 → 模块 ID」映射后再失效对应模块。
    const workspaceFiles = new Map(Object.entries(devSourceEntries)
      .filter(([id]) => id.startsWith('@gugu/'))
      .map(([, path]) => {
        const id = resolve(__dirname, path)
        return [realpathSync(id), id]
      }))
    const workspaceDirs = workspacePackageSources()
    server.watcher.add([...workspaceFiles.keys(), ...workspaceDirs.map(entry => entry.real)])
    const invalidateWorkspaceModule = (file: string) => {
      const id = workspaceFiles.get(file) ?? workspaceModuleId(workspaceDirs, file)
      if (!id) return
      const module = server.moduleGraph.getModuleById(id)
      if (!module) return
      server.moduleGraph.invalidateModule(module)
      void server.reloadModule(module)
    }
    server.watcher.on('change', invalidateWorkspaceModule)
    server.watcher.on('add', invalidateWorkspaceModule)
    server.middlewares.use(async (req, res, next) => {
      if (req.method !== 'GET' || (req.url ?? '').split('?')[0] !== '/@vite/client') return next()
      try {
        const client = await server.transformRequest('/@vite/client')
        if (!client) return next()
        const code = client.code.replace(/(import\s+["'])\/@fs\/[^"'\r\n]+\/vite\/dist\/client\/env\.mjs(?=["'])/u, '$1/@vite/env')
        if (code === client.code) return next()
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }).end(code)
      } catch (error) { next(error) }
    })
  },
}

const adminEntry: Plugin = {
  name: 'admin-entry',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const url = (req.url || '').split('?')[0]
      const isAdminPage = url === '/admin' || (url.startsWith('/admin/') && !/\.[a-z0-9]+$/i.test(url))
      if (isAdminPage) req.url = '/admin/index.html'
      next()
    })
  },
}
const devAllowedHosts = (process.env.GUGU_UI_DEV_HOSTS ?? '')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean)

const localRuntimeAliases = process.env.VITE_USE_LOCAL_RUNTIME === '1'
  ? [
      // Integration CI / 本地联调可显式使用 sibling Runtime；生产镜像默认走 npm 包。
      { find: 'gugu-interaction-runtime/vue', replacement: resolve(__dirname, '../../../gugu-interaction-runtime/dist-lib/vue.js') },
      { find: 'gugu-interaction-runtime', replacement: resolve(__dirname, '../../../gugu-interaction-runtime/dist-lib/index.js') },
    ]
  : []

export default {
  // 编辑器按需加载，提前优化这些依赖以避免首次打开时重建缓存使旧模块地址失效。
  optimizeDeps: {
    exclude: ['@gugu/core/agent/sessions/tool-labels'],
    include: [
      // 通过预构建 URL 加载共享契约，避免开发工作区中文路径生成失效的 /@fs/ URL。
      '@gugu/core/contracts', '@gugu/core/desktop', '@gugu/core/agent/chat-sse', '@gugu/auth/contracts', '@gugu/email/contracts',
      '@gugu/core/preferences/text-upload', '@gugu/core/im/user-bots',
      '@gugu/core/agent/commands/help', '@gugu/core/agent/commands/menu', '@gugu/core/agent/tool-result-format',
      '@gugu/core/agent/config/voice-availability', '@gugu/core/agent/sessions/state-labels', '@gugu/core/agent/sessions/ui-labels',
      '@gugu/core/agent/shell-activity',
      '@gugu/desktop-contracts/file-preview',
      'vue-codemirror', 'codemirror', '@codemirror/view', '@codemirror/state',
      '@codemirror/language', '@codemirror/autocomplete', '@lezer/highlight',
      '@codemirror/lang-markdown', '@codemirror/lang-javascript', '@codemirror/lang-python',
      '@codemirror/lang-css', '@codemirror/lang-html', '@codemirror/lang-json',
      '@codemirror/lang-yaml', '@codemirror/lang-xml', '@codemirror/lang-sql',
      '@codemirror/lang-java', '@codemirror/lang-go', '@codemirror/lang-rust',
      '@codemirror/lang-cpp', '@codemirror/legacy-modes/mode/shell',
    ],
  },
  define: {
    __BUILTIN_SKILL_CARDS__: JSON.stringify(builtinSkillCards),
    __APP_VERSION__: JSON.stringify(APP_VER),
    __APP_RELEASE__: JSON.stringify(APP_RELEASE),
    __APP_BUILT_AT__: JSON.stringify(APP_BUILT_AT),
    __RUNTIME_VERSION__: JSON.stringify(RUNTIME_VER),
  },
  plugins: [
    vue(),
    devSourceUrls,
    adminEntry,
    versionJsonPlugin,
    Components({
      resolvers: [ArcoResolver({ sideEffect: true })],
      dts: 'components.d.ts',   // 生成全局组件类型声明，供 vue-tsc / 编辑器识别（已 gitignore）
    }),
    AutoImport({
      imports: ['vue', 'vue-router', 'pinia'],
      resolvers: [ArcoResolver()],
      dts: 'auto-imports.d.ts', // 生成自动导入（ref/computed/watch…）类型声明（已 gitignore）
    }),
  ],
  resolve: {
    alias: [
      { find: '@', replacement: resolve(__dirname, 'src/shared') },
      { find: '@web', replacement: resolve(__dirname, 'src/web') },
      { find: '@desktop', replacement: resolve(__dirname, 'src/desktop') },
      ...localRuntimeAliases,
      // 统一到 Gugu-web 的 Vue，避免产生两份响应式运行时。
      { find: 'vue', replacement: resolve(__dirname, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') },
    ],
    dedupe: ['vue'],
  },
  build: {
    // Lightning CSS 会把部分 backdrop-filter 标准属性错误折叠为仅带前缀声明，
    // 导致生产 Chrome 的多层玻璃材质退化为半透明。使用 esbuild 压缩 CSS，保留兼容声明。
    cssMinify: 'esbuild',
    rollupOptions: {
      input: {
        main:  resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin/index.html'),
      },
      output: {
        // admin 打包产物放到 dist/admin/ 下
        entryFileNames: (chunk) =>
          chunk.name === 'admin' ? 'admin/assets/[name]-[hash].js' : 'assets/[name]-[hash].js',
        chunkFileNames: (chunk) =>
          chunk.name?.startsWith('admin') ? 'admin/assets/[name]-[hash].js' : 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    // 开发端口可由启动脚本注入，便于与后端端口区分。
    port: Number(process.env.GUGU_UI_DEV_PORT) || 5173,
    host: true,
    // Dockerfile 等部署文件不属于前端模块，Mutagen 同步时不能触发 Vite HMR。
    watch: {
      ignored: ['**/Dockerfile', '**/dist/**', '**/dist-admin/**', '**/dist-desktop/**'],
    },
    // 与 Admin dev server 保持一致，确保 @vite/client 始终拿到具体布尔值。
    forwardConsole: false,
    // 通过自定义域名/内网穿透访问 dev server 时，需把域名加入白名单，否则 Vite 拦截 Host 头
    // 用主机名访问开发服务器时需要放行；额外域名通过 GUGU_UI_DEV_HOSTS 追加。
    allowedHosts: ['myhome.coffeiz.space', hostname(), ...devAllowedHosts],
    proxy: {
      // Cookie 鉴权的终端 WebSocket 会校验 Origin 与 Host 同源。
      // 终端与其他 API 使用同一个 Node Host，保留浏览器 Host 供 WebSocket 检查。
      '^/api/v1/terminals/': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:9595',
        changeOrigin: false,
        ws: true,
      },
      // 本地开发默认使用 Node WebUI Host；其他拓扑通过 VITE_API_PROXY_TARGET 显式指定后端。
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:9595',
        changeOrigin: true,
        xfwd: true,
        ws: true,
      },
    },
  },
  test: {
    // 纯逻辑单测（Vitest）。jsdom 环境：DOMPurify 等依赖 DOM 的工具需要 window。
    // 复用上方 resolve.alias（@ → src）。组件/E2E 后续再加（见 docs/security 报告 P1-a）。
    // 不碰 DOM 的测试文件首行加 `// @vitest-environment node` 跳过 jsdom——
    // 环境搭建是测试耗时大头，全量 33s → 15s（2026-09-17 实测）；新测试文件默认照此办理。
    environment: 'jsdom',
    setupFiles: ['tests/setup/browser.ts'],
    // Node 26 的全局 Web Storage 会遮蔽 jsdom 的按页面隔离存储。
    // 测试使用 jsdom 实现，保留真实的持久化/不可用路径断言。
    // https://github.com/vitest-dev/vitest/issues/10867
    execArgv: ['--no-experimental-webstorage'],
    include: ['tests/**/*.{test,spec}.{js,ts}'],
  },
} satisfies UserConfig
