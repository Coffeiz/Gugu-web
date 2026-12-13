import { expect, type Page } from '@playwright/test'

/** 只清理本轮上传到个人文件根目录的合成文本文件。 */
export async function removePersonalFixtures(page: Page, names: string[]) {
  if (!names.length) return
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'gugu_user_csrf_token')
  if (!csrf) throw new Error('测试账号缺少防伪令牌')
  for (const name of names) {
    if (!/^e2e-(?:text-cache|phase)-[a-f0-9-]+$/.test(name)) throw new Error('测试文件名无效')
    const response = await page.request.delete('/api/v1/files/personal/entries', {
      params: { path: `${name}.txt` },
      headers: { 'X-CSRF-Token': decodeURIComponent(csrf.value) },
    })
    expect(response.ok(), `清理测试文件失败，HTTP ${response.status()}`).toBeTruthy()
  }
}
