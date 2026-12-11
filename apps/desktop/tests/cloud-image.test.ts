import { expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopCloudImage } from '../src/main/agent/cloud/image.js'

it('cloud image retries the same authenticated request and rejects results after an account change', async () => {
  let session: RemoteSession = { provider: 'managed', origin: 'https://example.test',
    accountId: '12345678-1234-4123-8123-123456789012', token: 'synthetic' }
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ available: true, version: 'preset', priceCny: '0.020000' }))
    .mockRejectedValueOnce(new TypeError('connection closed'))
    .mockResolvedValueOnce(Response.json({ images: ['fixture'] }))
    .mockImplementationOnce(async () => {
      session = { ...session, token: 'switched' }
      return Response.json({ images: ['old-account-image'] })
    })
  const client = createDesktopCloudImage({ read: async () => session }, send)
  expect(await client.configuration()).toEqual({ managed: true, version: 'preset', priceCny: '0.020000' })
  const request = { requestId: 'fixture-id', args: { prompt: 'fixture' } }
  expect(await client.generate(request)).toEqual({ images: ['fixture'] })
  expect(send.mock.calls[1]?.[1]?.body).toEqual(send.mock.calls[2]?.[1]?.body)
  expect(new Headers(send.mock.calls[2]?.[1]?.headers).get('Authorization')).toBe('Bearer synthetic')
  await expect(client.generate(request)).rejects.toThrow('账号已切换')
})
