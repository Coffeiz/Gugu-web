import { test, expect } from '@playwright/test'
import { removePersonalFixtures } from './fixtures/personalFiles'

/**
 * CI 关键路径之一：文件库上传 → 卡片出现 → 删除。不依赖测试账号已有数据（个人
 * 文件目录为空也能跑），使用隔离的 Web Host 本地存储，上传直接落
 * 盘，流程和生产一致但不需要真实云凭证。
 */
test('文件库：上传文件出现卡片，删除后卡片消失', async ({ page }) => {
  await page.goto('/files')
  await expect(page.locator('.files-page')).toBeVisible()

  // 上传入口在「个人文件」目录内部，不在文件库顶层的文件夹卡片列表上。
  await page.locator('.folder-card', { hasText: '个人文件' }).first().click()
  await expect(page.locator('.file-browser-panel')).toBeVisible()

  const baseName = `e2e-${Date.now()}`   // 卡片只显示不带扩展名的文件名，扩展名单独渲染成图标角标
  await page.setInputFiles('.fub input[type="file"]', {
    name: `${baseName}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from('gugu e2e smoke'),
  })

  const card = page.locator('.fc-card', { hasText: baseName })
  await expect(card).toBeVisible({ timeout: 15000 })

  await card.hover()
  await card.locator('.file-card-btn.del[title="移到回收站"]').click()
  await page.locator('.confirm-dialog-confirm').click()

  await expect(page.locator('.fc-card', { hasText: baseName })).toHaveCount(0)
})

test('文件库：文本保存后关闭并重开仍显示最新内容', async ({ page }) => {
  await page.goto('/files')
  await expect(page.locator('.files-page')).toBeVisible()
  await page.locator('.folder-card', { hasText: '个人文件' }).first().click()
  await expect(page.locator('.file-browser-panel')).toBeVisible()

  const baseName = `e2e-text-cache-${Date.now()}`
  const updatedContent = 'gugu e2e text cache updated'
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  try {
    await page.setInputFiles('.fub input[type="file"]', {
      name: `${baseName}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('gugu e2e text cache original'),
    })

    const card = page.locator('.fc-card', { hasText: baseName })
    await expect(card).toBeVisible({ timeout: 15000 })
    await card.click()

    const editor = page.locator('.fpw-root .cm-content')
    await expect(editor).toBeVisible({ timeout: 15000 })
    const saveResponse = page.waitForResponse(response => {
      const url = new URL(response.url())
      return response.request().method() === 'POST' && url.pathname === '/api/v1/files/personal/content'
        && url.searchParams.get('path') === `${baseName}.txt` && url.searchParams.get('overwrite') === '1'
    })

    await editor.click()
    await page.keyboard.press('ControlOrMeta+A')
    await editor.pressSequentially(updatedContent, { delay: 10 })
    await expect(editor).toContainText(updatedContent)
    const response = await saveResponse
    expect(response.ok()).toBeTruthy()
    // 编辑器可能分批保存，仅收到首个上传响应不能证明最后一次输入已持久化。
    await expect.poll(async () => {
      const saved = await page.request.get('/api/v1/files/personal/content', { params: { path: `${baseName}.txt` } })
      expect(saved.ok()).toBeTruthy()
      return saved.text()
    }, { timeout: 15000 }).toBe(updatedContent)

    await page.locator('.fpw-root .fpw-close-btn').click()
    await expect(page.locator('.fpw-root')).toHaveCount(0)
    await card.click()
    await expect(page.locator('.fpw-root .cm-content')).toContainText(updatedContent, { timeout: 15000 })
    expect(pageErrors).toEqual([])
  } finally {
    const closeButton = page.locator('.fpw-root .fpw-close-btn')
    if (await closeButton.isVisible()) await closeButton.click()
    await removePersonalFixtures(page, [baseName])
  }
})
