// @vitest-environment jsdom
import { createApp, reactive, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import GuguChatMessageRow from '@/components/common/gugu-chat/messages/GuguChatMessageRow.vue'
import type { ChatMessage } from '@/components/common/gugu-chat/chatTypes'
import { chatBillingUrlKey, chatRetryKey, latestRetryCandidate } from '@/components/common/gugu-chat/messages/chatPresentationAccess'

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))

it.each(['user', 'ai'])('余额不足使用专属气泡，并链接到账单页（%s）', role => {
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: { id: 1, role, text: role === 'user' ? '测试' : '', time: '',
      runOutcome: { status: 'failed', runId: 'run', errorCode: 'insufficient_credits' } },
    sessionId: 1, isGroupSession: false, interactionAnswerMode: 'inline',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  })
  app.config.globalProperties.$t = (key: string) => key
  app.provide(chatBillingUrlKey, () => 'https://cloud.example.test/billing')
  app.mount(host)
  try {
    const bubble = host.querySelector('.is-credit-error')
    expect(bubble?.textContent).toContain('auth.insufficientCredits')
    const link = bubble?.querySelector('a')
    expect(link?.href).toBe('https://cloud.example.test/billing')
    expect(link?.target).toBe('_blank')
  } finally { app.unmount() }
})

it('MiniMax 余额不足显示厂商提示且不展示云账单链接', () => {
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: { id: 1, role: 'user', text: '测试', time: '',
      runOutcome: { status: 'failed', runId: 'run', errorCode: 'minimax_balance_insufficient' } },
    sessionId: 1, isGroupSession: false, interactionAnswerMode: 'inline',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  })
  app.config.globalProperties.$t = (key: string) => key
  app.provide(chatBillingUrlKey, () => 'https://cloud.example.test/billing')
  app.mount(host)
  try {
    expect(host.textContent).toContain('chatUi.minimaxBalanceInsufficient')
    expect(host.querySelector('a')).toBeNull()
  } finally { app.unmount() }
})

it('新消息发送后隐藏旧重试入口，回复完成后也不恢复', async () => {
  const messages = reactive<ChatMessage[]>([
    { id: 1, role: 'user', text: '第一条', time: '', runOutcome: { status: 'failed' } },
  ])
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: messages[0], sessionId: 1, isGroupSession: false, interactionAnswerMode: 'inline',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  })
  app.config.globalProperties.$t = (key: string) => key
  const retry = vi.fn()
  app.provide(chatRetryKey, { available: msg => latestRetryCandidate(messages)?.id === msg.id, retry })
  app.mount(host)
  try {
    const button = () => host.querySelector<HTMLButtonElement>('[role="status"] button')
    button()?.click()
    expect(retry).toHaveBeenCalledWith(messages[0])
    messages.push({ id: 2, role: 'user', text: '新消息', time: '' })
    await nextTick()
    expect(button()).toBeNull()
    messages.push({ id: 3, role: 'ai', text: '回复完成', time: '' })
    await nextTick()
    expect(button()).toBeNull()
    expect(host.textContent).toContain('chatUi.runFailed')
  } finally { app.unmount() }
})

it.each(['unknown', 'failed'] as const)('确认恢复超时保留警告且不可重试（%s）', status => {
  const msg: ChatMessage = { id: 1, role: 'user', text: '测试', time: '',
    runOutcome: { status, errorCode: 'interaction_resume_timeout' } }
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg, sessionId: 1, isGroupSession: false, interactionAnswerMode: 'inline',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  })
  app.config.globalProperties.$t = (key: string) => key
  app.provide(chatRetryKey, { available: item => latestRetryCandidate([msg])?.id === item.id, retry: vi.fn() })
  app.mount(host)
  try {
    const hint = host.querySelector('[role="status"]')
    expect(hint?.textContent).toContain('chatUi.runUnconfirmed')
    expect(hint?.textContent).toContain('chatUi.resumeTimeoutDetail')
    expect(hint?.querySelector('svg')).toBeTruthy()
    expect(hint?.querySelector('button')).toBeNull()
  } finally { app.unmount() }
})
