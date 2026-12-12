import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('画布便签从正文按住可拖动，松手后轻点标题或正文才进入编辑', async ({ page }) => {
  await page.goto('/e2e/fixtures/mind-canvas-note.html')
  const card = page.locator('.canvas-note-wrap')
  const body = card.getByText('画布正文', { exact: true })
  const title = card.getByText('测试便签', { exact: true })
  const editor = card.locator('[contenteditable="true"]')
  await expect(body).toBeVisible()
  const position = await card.boundingBox()
  const text = await body.boundingBox()
  expect(position).not.toBeNull()
  expect(text).not.toBeNull()

  await page.mouse.move(text!.x + 12, text!.y + 8)
  await page.mouse.down()
  await expect(editor).toHaveCount(0)
  await page.mouse.move(text!.x + 125, text!.y + 48, { steps: 12 })
  await page.mouse.up()
  await expect.poll(async () => (await card.boundingBox())?.x).not.toBe(position!.x)
  await expect(editor).toHaveCount(0)

  await title.click()
  await expect(card.locator('input')).toBeFocused()
  await page.locator('.mind-canvas').click({ position: { x: 15, y: 15 } })
  await expect(editor).toHaveCount(0)
  await body.click()
  await expect(editor).toBeFocused()
})
