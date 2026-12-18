// @vitest-environment jsdom
import { createApp } from 'vue'
import { expect, it, vi } from 'vitest'
import GuguChatMessageRow from '@/components/common/gugu-chat/messages/GuguChatMessageRow.vue'
import { chatBillingUrlKey } from '@/components/common/gugu-chat/conversation/chatPresentationAccess'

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
