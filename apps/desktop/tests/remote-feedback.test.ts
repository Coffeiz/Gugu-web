import { randomUUID } from 'node:crypto'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { RemoteSession } from '@gugu/auth/contracts'
import { expect, it, vi } from 'vitest'
import { createRemoteFeedbackHandlers } from '../src/main/modules/auth/feedback.js'

it('submits only to the SaaS account that opened the feedback form', async () => {
  const session: RemoteSession = {
    origin: 'https://saas.example.test',
    accountId: randomUUID(),
    provider: 'managed',
    token: 'device-credential',
  }
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }))
  const submit = createRemoteFeedbackHandlers({ read: async () => session }, request)[DESKTOP_CHANNELS.remoteFeedback]
  const data = { origin: session.origin, accountId: session.accountId, category: 'bug', content: 'Synthetic feedback' }

  await expect(submit({ ...data, accountId: randomUUID() })).rejects.toMatchObject({ code: 'session_changed' })
  await expect(submit({ ...data, origin: 'https://other.example.test' })).rejects.toMatchObject({ code: 'session_changed' })
  await expect(submit({ ...data, content: 'x'.repeat(1001) })).rejects.toMatchObject({ code: 'invalid_request' })
  expect(request).not.toHaveBeenCalled()

  await expect(submit(data)).resolves.toBeNull()
  expect(request).toHaveBeenCalledOnce()
  const [url, options] = request.mock.calls[0]!
  expect(String(url)).toBe(session.origin + '/api/v1/feedback')
  expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer ' + session.token)
  expect(JSON.parse(String(options?.body))).toEqual({ category: data.category, content: data.content })
})
