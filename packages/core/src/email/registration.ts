import { renderSmtpDraftMessage } from './smtp-test.js'
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto'
export const REGISTRATION_CODE_TTL_SECONDS = 10 * 60
export const REGISTRATION_CODE_COOLDOWN_SECONDS = 60
export const REGISTRATION_CODE_MAX_ATTEMPTS = 5

export function emailKey(email: string): string {
  return createHash('sha256').update(email, 'utf8').digest('hex')
}

export function codeDigest(secret: string, email: string, code: string): string {
  return createHmac('sha256', secret).update(`${email}\0${code}`, 'utf8').digest('hex')
}

export function safeEqual(left: string | null, right: string): boolean {
  if (!left) return false
  const leftBytes = Buffer.from(left, 'ascii')
  const rightBytes = Buffer.from(right, 'ascii')
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

export function registrationCodeLimits() {
  return {
    bucket: 'register-code',
    limit: 5,
    windowSeconds: 3600,
    deviceLimit: 3,
    deviceWindowSeconds: 3600,
    failClosed: true,
  } as const
}

export function generateRegistrationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export function registrationMessage(code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid registration code')
  return renderSmtpDraftMessage({
    template: 'security', subject: '咕咕 · 注册验证码', title: '验证你的邮箱',
    preheader: '请在注册页面输入下方验证码，完成咕咕账号注册。',
    verificationCode: code,
    body: `验证码 ${REGISTRATION_CODE_TTL_SECONDS / 60} 分钟内有效，请勿向他人透露。\n如果你没有申请注册，请忽略这封邮件。`,
  })
}

export async function issueRegistrationCode(
  email: string,
  codeStore: {
    createCode(): string
    reserve(email: string, code: string): Promise<boolean>
    clear(email: string, code: string): Promise<void>
  },
  emailIsOccupied: (email: string) => Promise<boolean>,
  sendRegistrationVerification: (email: string, code: string) => Promise<boolean>,
): Promise<{ ok: true } | { ok: false; detail: string }> {
  if (await emailIsOccupied(email)) return { ok: true }

  let code: string
  try {
    code = codeStore.createCode()
    if (!await codeStore.reserve(email, code)) return { ok: true }
  } catch {
    return { ok: false, detail: '验证码服务暂不可用，请稍后重试' }
  }

  let sent = false
  try {
    sent = await sendRegistrationVerification(email, code)
  } catch {
    sent = false
  }
  if (!sent) {
    try {
      await codeStore.clear(email, code)
    } catch {
      // 清理失败不应把邮件发送失败误报为成功，也不应暴露存储细节。
    }
    return { ok: false, detail: '验证码邮件发送失败，请稍后重试' }
  }
  return { ok: true }
}
