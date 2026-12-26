import type { MailAccountSummary, MailOAuthProvider } from '@gugu/email/contracts'
import type { MailAccess } from '@/api/mail'
import { post } from '@/api/client'

export const webMailAccess: MailAccess = {
  request: command => post('/mail/command', command),
  oauth: {
    providers: () => post<MailOAuthProvider[]>('/mail/oauth', { action: 'oauthProviders' }),
    async connect(provider, email, accountId) {
      const popup = window.open('about:blank', '_blank', 'popup,width=540,height=720')
      if (!popup) throw new Error('请允许打开邮箱授权窗口')
      popup.opener = null
      try {
        const { address, state } = await post<{ address: string; state: string }>('/mail/oauth', {
          action: 'oauthConnect', provider, email, accountId,
        })
        const url = new URL(address)
        const expected = provider === 'gmail' ? 'https://accounts.google.com' : 'https://login.microsoftonline.com'
        if (url.origin !== expected || url.searchParams.get('redirect_uri') !== location.origin + '/mail-oauth.html')
          throw new Error('邮箱授权地址与当前站点不匹配')
        const channel = new BroadcastChannel('mail-oauth-' + state)
        let timer: number | undefined
        let closed: number | undefined
        try {
          const code = await new Promise<string>((resolve, reject) => {
            timer = window.setTimeout(() => reject(new Error('邮箱授权超时')), 180000)
            closed = window.setInterval(() => {
              if (popup.closed) reject(new Error('邮箱授权窗口已关闭'))
            }, 1000)
            channel.onmessage = event => typeof event.data === 'string' && event.data
              ? resolve(event.data) : reject(new Error('邮箱授权已取消'))
            popup.location.replace(address)
          })
          return await post<MailAccountSummary>('/mail/oauth', { action: 'oauthFinish', state, code })
        } finally {
          window.clearInterval(closed)
          window.clearTimeout(timer)
          channel.close()
        }
      } finally { popup.close() }
    },
  },
}
