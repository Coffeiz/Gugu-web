import { decryptByokCredential } from '../../../../src/modules/byok/crypto.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { decryptReasoningPayload, encryptReasoningPayload } from '../../../../src/modules/agent/run/reasoning/crypto.js'

test('推理状态信封兼容既有 BYOK 解密器，密文损坏或错误密钥均拒绝', () => {
  const plain = '{"synthetic":"私有数据"}', key = 'synthetic-key', sealed = encryptReasoningPayload(plain, key, 1)
  assert.equal(decryptReasoningPayload(sealed, () => key), plain)
  assert.equal(decryptByokCredential({ encrypted_value: sealed.encryptedPayload, nonce: sealed.payloadNonce,
    encrypted_data_key: sealed.encryptedDataKey, key_version: sealed.keyVersion } as never, () => key), plain)
  assert.equal(JSON.stringify(sealed).includes('私有数据'), false)
  assert.throws(() => decryptReasoningPayload(sealed, () => 'other'), /无法安全解密/)
  assert.throws(() => decryptReasoningPayload({ ...sealed, payloadDigest: '0'.repeat(64) }, () => key), /无法安全解密/)
})
