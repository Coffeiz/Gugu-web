import { renderEmailPreview } from '@gugu/core/email-preview'
import { CoreError, isThemePalette, type ThemePalette } from '@gugu/core'
import type { FastifyInstance, preHandlerHookHandler } from 'fastify'

export type SmtpPreviewTemplate = 'notification' | 'reminder' | 'report' | 'security' | 'test'
export type SmtpPreviewTheme = 'light' | 'dark'
export type SmtpPreviewPalette = ThemePalette

const templates = new Set<SmtpPreviewTemplate>(['notification', 'reminder', 'report', 'security', 'test'])
const themes = new Set<SmtpPreviewTheme>(['light', 'dark'])

function previewInput(value: unknown): { template: SmtpPreviewTemplate; theme: SmtpPreviewTheme; palette: SmtpPreviewPalette } {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CoreError('invalid_request', '请求体无效')
  const body = value as Record<string, unknown>
  const template = body.template === undefined ? 'notification' : body.template
  const theme = body.theme === undefined ? 'light' : body.theme
  const palette = body.palette === undefined ? 'neutral' : body.palette
  if (typeof template !== 'string' || !templates.has(template as SmtpPreviewTemplate))
    throw new CoreError('invalid_request', 'template 无效')
  if (typeof theme !== 'string' || !themes.has(theme as SmtpPreviewTheme))
    throw new CoreError('invalid_request', 'theme 无效')
  if (!isThemePalette(palette))
    throw new CoreError('invalid_request', 'palette 无效')
  return {
    template: template as SmtpPreviewTemplate,
    theme: theme as SmtpPreviewTheme,
    palette: palette as SmtpPreviewPalette,
  }
}

export function renderUserSmtpPreview(value: unknown): { html: string } {
  const { template, theme, palette } = previewInput(value)
  const { html } = renderEmailPreview({
    template, theme, palette,
    subject: '咕咕 · 邮件样式测试',
    title: '邮件样式测试',
    preheader: '咕咕为你整理了一封结构清晰的邮件',
    body: '这是来自咕咕开发页面的邮件样式测试，收到即表示 SMTP 配置和邮件模板均可用。',
    sections: [{ heading: '模板预览', text: `当前模板：${template}` }],
  })
  return { html }
}

export function registerUserSmtpPreviewRoute(app: FastifyInstance, requireUser: preHandlerHookHandler): void {
  app.post('/api/v1/preferences/smtp/preview', { preHandler: requireUser }, async (request) =>
    renderUserSmtpPreview(request.body))
}
