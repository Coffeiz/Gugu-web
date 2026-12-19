import { describe, expect, it } from 'vitest'
import { isRelativeFileLink } from '@/utils/fileLinks'
import { decodeMindFileReference } from '@/composables/mind/fileReference'
import { encodeFileReferenceId } from '@gugu/core/file-reference'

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
  it('解码可读路径引用，保留中文与括号', () => {
    expect(decodeMindFileReference('personal/合成目录/说明.md')).toEqual({ directoryId: 'personal', relativePath: '合成目录/说明.md' })
    expect(decodeMindFileReference(encodeFileReferenceId({ directoryId: 'project:87', relativePath: '点子池 (草稿).md' })))
      .toEqual({ directoryId: 'project:87', relativePath: '点子池 (草稿).md' })
    expect(decodeMindFileReference('desktop:11111111-2222-4333-8444-555555555555/a.md'))
      .toEqual({ directoryId: 'desktop:11111111-2222-4333-8444-555555555555', relativePath: 'a.md' })
  })

  it('拒绝旧 base64 链接、越界路径与非法根', () => {
    const legacy = 'path-' + Buffer.from(JSON.stringify({ directoryId: 'personal', relativePath: 'a.md', identity: '1.2.3' })).toString('base64url')
    expect(decodeMindFileReference(legacy)).toBeNull()
    expect(decodeMindFileReference('personal/../secret.md')).toBeNull()
    expect(decodeMindFileReference('personal/%2e%2e/secret.md')).toBeNull()
    expect(decodeMindFileReference('personal//a.md')).toBeNull()
    expect(decodeMindFileReference('project:0/a.md')).toBeNull()
    expect(decodeMindFileReference('drop-' + 'A'.repeat(40))).toBeNull()
  })
})
