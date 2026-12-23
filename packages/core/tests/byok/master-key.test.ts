import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { deriveMasterKey } from '../../src/byok/master-key.js'

it('凭据主密钥派生兼容 base64、十六进制与任意口令', () => {
  const hex = 'a'.repeat(64)
  expect(deriveMasterKey(hex).toString('hex')).toBe(hex)
  const raw = Buffer.alloc(32, 7)
  expect(deriveMasterKey(raw.toString('base64'))).toEqual(raw)
  expect(deriveMasterKey('arbitrary-passphrase').toString('hex')).toBe(
    createHash('sha256').update('arbitrary-passphrase').digest('hex'),
  )
  expect(deriveMasterKey('arbitrary-passphrase').length).toBe(32)
  expect(() => deriveMasterKey('')).toThrow()
  expect(() => deriveMasterKey('   ')).toThrow()
})
