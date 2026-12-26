import { expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopCloudImage } from '../src/main/modules/agent/cloud/image.js'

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

it('云端生图配置瞬时失败只重查一次，鉴权失败或切换账号时停止', async () => {
  let session: RemoteSession | null = { provider: 'managed', origin: 'https://example.test',
    accountId: '12345678-1234-4123-8123-123456789012', token: 'synthetic' }
  const send = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ available: true, version: 'preset', priceCny: '0.02' }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockImplementationOnce(async () => {
      session = null
      return new Response(null, { status: 502 })
    })
  const client = createDesktopCloudImage({ read: async () => session }, send)
  expect(await client.configuration()).toMatchObject({ managed: true, version: 'preset' })
  expect(await client.configuration()).toBeNull()
  expect(await client.configuration()).toBeNull()
  expect(send).toHaveBeenCalledTimes(4)
})

it('云生图响应体中断仅重取同一请求，网关失败时不转发上游私有文本', async () => {
  const session: RemoteSession = { provider: 'managed', origin: 'https://example.test',
    accountId: '12345678-1234-4123-8123-123456789012', token: 'synthetic' }
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('{"images":['))
    .mockResolvedValueOnce(Response.json({ images: ['fixture'] }))
    .mockResolvedValueOnce(Response.json({ error: { message: '合成私有错误' } }, { status: 502 }))
  const client = createDesktopCloudImage({ read: async () => session }, send)
  const body = { requestId: 'synthetic-id', args: { prompt: 'fixture' } }
  await expect(client.generate(body)).resolves.toEqual({ images: ['fixture'] })
  expect(send.mock.calls[0]?.[1]?.body).toEqual(send.mock.calls[1]?.[1]?.body)
  await expect(client.generate(body)).rejects.toThrow('咕咕云未能获取生成的图片，请检查上游服务或网络')
  expect(send).toHaveBeenCalledTimes(3)
})
