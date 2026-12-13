import { describe, expect, it } from 'vitest'
import { isRelativeFileLink } from '@/utils/fileLinks'
import { decodeMindFileReference } from '@/composables/mind/fileReference'

describe('相对文件链接识别', () => {
  it('接受相对路径，排除外链、协议和锚点', () => {
    expect(isRelativeFileLink('https://example.test/a.md')).toBe(false)
    expect(isRelativeFileLink('#section')).toBe(false)
    expect(isRelativeFileLink('gugu://open-object/file/1')).toBe(false)
    expect(isRelativeFileLink('../guide.md')).toBe(true)
    expect(isRelativeFileLink('./目录/封面.png')).toBe(true)
    expect(isRelativeFileLink('%E0%A4%A')).toBe(false)
  })
})

describe('聊天中的文件引用', () => {
  function encode(payload: object) {
    return 'path-' + Buffer.from(JSON.stringify(payload)).toString('base64url')
  }

  it.each(['personal', 'desktop:11111111-2222-4333-8444-555555555555'])('可打开历史链接中目录键被写错的 Markdown 文件（%s）', directoryId => {
    const file = { relativePath: '合成目录/说明.md', identity: '10.20.1796585239235175017' }
    expect(decodeMindFileReference(encode({ directoryAd: directoryId, ...file }))).toEqual({ directoryId, ...file })
    expect(decodeMindFileReference(encode({ directoryId, ...file }))).toEqual({ directoryId, ...file })
  })

  it('恢复历史链接时保留身份要求和标准字段优先级', () => {
    const file = { relativePath: '说明.md', identity: '10.20.30', directoryAd: 'personal' }
    expect(decodeMindFileReference(encode({ ...file, identity: undefined }))).toBeNull()
    expect(decodeMindFileReference(encode({ ...file, directoryId: 'invalid' }))).toBeNull()
    expect(decodeMindFileReference(encode({ ...file, kind: 'folder' }))).toBeNull()
  })
})
