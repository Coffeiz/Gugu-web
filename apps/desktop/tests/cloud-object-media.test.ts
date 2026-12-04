import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import type { ProviderTransportFactory, ProviderHttpRequest } from '#core-source/agent/providers/contracts.js'
import { uploadCloudObject } from '../src/main/agent/cloud/object-media.js'

it('桌面只向 SaaS 申请授权，媒体使用带长度的独立 PUT 流', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-object-media-'))
  const path = join(directory, 'image.png')
  const contents = Buffer.from('synthetic bytes')
  await writeFile(path, contents)
  const file = await open(path, 'r')
  const preset = '10000000-0000-4000-8000-000000000001'
  const reference = 'gugu-media://20000000-0000-4000-8000-000000000001'
  const url = 'https://objects.example.invalid/asset?X-Amz-Signature=synthetic'
  const base_url = 'https://gateway.example.invalid/api/v1/desktop/inference/v1'
  const requests: ProviderHttpRequest[] = []
  const factory: ProviderTransportFactory = { snapshot: () => ({
    networkIdentity: 'fixture', create: () => ({
      async request(request) {
        requests.push(request)
        return { status: 201, headers: {}, body: (async function* () {
          yield Buffer.from(JSON.stringify({ upload_url: url, reference }))
        })(), cancel() {} }
      },
      async close() {},
    }),
  }) }
  try {
    const block = await uploadCloudObject({ model: 'fixture', base_url }, preset, factory, file, 'image', 'image/png',
      contents.length, () => 'digest', AbortSignal.timeout(5000), () => ({
        async request(request: ProviderHttpRequest) {
          expect(request.url).toBe(url)
          expect(request.bodyLength).toBe(contents.length)
          expect(request.headers).toEqual({ 'content-type': 'image/png', 'if-none-match': '*' })
          const chunks = []
          for await (const bytes of request.body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(bytes))
          expect(Buffer.concat(chunks)).toEqual(contents)
          return { status: 200, headers: {}, body: (async function* () {})(), cancel() {} }
        },
        async close() {},
      }) as ReturnType<NonNullable<Parameters<typeof uploadCloudObject>[9]>>)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ url: base_url + '/media/object/' + preset, body: { kind: 'image', mime: 'image/png', size: contents.length } })
    expect(block).toEqual({ type: 'image', source: { type: 'url', url: reference } })
  } finally {
    await file.close()
    await rm(directory, { force: true, recursive: true })
  }
})
