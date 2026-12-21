import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { parse, compileStyle } = createRequire(import.meta.url)('vue/compiler-sfc') as typeof import('vue/compiler-sfc')

test.use({ storageState: { cookies: [], origins: [] } })

test('咕咕球的编译样式随主题切换鸟形图标且不影响页面背景', async ({ page }) => {
  const source = readFileSync(new URL('../src/shared/components/common/gugu-chat/window/GuguChatFab.vue', import.meta.url), 'utf8')
  const style = parse(source).descriptor.styles[0]!
  const compiled = compileStyle({ source: style.content, filename: 'GuguChatFab.vue', id: 'data-v-fab-test', scoped: true })
  expect(compiled.errors).toEqual([])
  await page.setContent(`<html data-theme="light"><head><style>${compiled.code}</style></head>
    <body><button><span class="ai-fab-logo" data-v-fab-test></span></button></body></html>`)
  const logo = page.locator('.ai-fab-logo')
  await expect(logo).toHaveCSS('background-image', /bird-colored\.svg/)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect(logo).toHaveCSS('background-image', /favicon-dark\.svg/)
  await expect(page.locator('html')).toHaveCSS('background-image', 'none')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(logo).toHaveCSS('background-image', /bird-colored\.svg/)
})
