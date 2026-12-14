// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { build } from 'vite'
import { uiRelease } from '../../scripts/ui-release'

it('横幅与 version.json 读取根目录产品版本', async () => {
  const expected = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')).version
  const { plugin, define } = uiRelease()
  expect(JSON.parse(define.__APP_RELEASE__)).toBe(expected)
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'silent', define,
    plugins: [plugin],
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL('../../src/shared/utils/consoleBanner.ts', import.meta.url)), formats: ['es'] },
    },
  })
  const [bundle] = Array.isArray(result) ? result : [result]
  if (!('output' in bundle)) throw new Error('Missing build output')
  const asset = bundle.output.find(item => item.fileName === 'version.json')
  if (asset?.type !== 'asset') throw new Error('Missing version.json')
  expect(JSON.parse(String(asset.source))).toEqual({
    version: expected,
    commit: JSON.parse(define.__APP_VERSION__),
    built: JSON.parse(define.__APP_BUILT_AT__),
    runtime: JSON.parse(define.__RUNTIME_VERSION__) || null,
  })
  expect(bundle.output.some(item => item.type === 'chunk' && item.code.includes(expected))).toBe(true)
})
