import assert from 'node:assert/strict'
import test from 'node:test'
import { CoreError } from '@gugu/core'
import {
  archiveMimeType,
  MAX_ARCHIVE_ENTRIES,
  MAX_COMPRESS_SOURCE_BYTES,
  MAX_EXTRACT_BYTES,
  nextArchiveName,
  safeArchivePath,
  splitArchiveFilename,
  supportedArchiveFormat,
} from '../../../src/modules/files/archive/rules.js'

test('归档路径兼容分隔符并拒绝绝对路径、盘符和穿越段', () => {
  assert.equal(safeArchivePath('目录\\子目录\\文件.txt'), '目录/子目录/文件.txt')
  assert.equal(safeArchivePath('./目录/文件.txt'), '目录/文件.txt')
  for (const value of ['../秘密.txt', 'a/../../秘密.txt', '/etc/passwd', 'C:\\temp\\x', 'C:relative', 'nul\0byte']) {
    assert.throws(() => safeArchivePath(value), (error) => error instanceof CoreError && error.code === 'invalid_request')
  }
})

test('解压名称冲突时保留扩展名并递增，文件扩展名统一小写', () => {
  const occupied = new Set(['报告.txt', '报告 (2).txt'])
  assert.deepEqual(splitArchiveFilename('报告.TXT'), { displayName: '报告', ext: 'txt' })
  assert.equal(nextArchiveName('报告.txt', occupied), '报告 (3).txt')
  assert.equal(nextArchiveName('空目录', new Set(['空目录']), true), '空目录 (2)')
})

test('归档规则保留限额并识别 ZIP 与 TAR 扩展名', () => {
  assert.equal(MAX_COMPRESS_SOURCE_BYTES, 512 * 1024 * 1024)
  assert.equal(MAX_EXTRACT_BYTES, 2 * 1024 * 1024 * 1024)
  assert.equal(MAX_ARCHIVE_ENTRIES, 10_000)
  assert.equal(supportedArchiveFormat('包', 'zip'), 'zip')
  assert.equal(supportedArchiveFormat('backup.tar', 'gz'), 'tar')
  assert.equal(supportedArchiveFormat('backup.tar-0123456789abcdef', 'gz'), 'tar')
  assert.equal(supportedArchiveFormat('ordinary', 'gz'), 'gzip')
  assert.equal(supportedArchiveFormat('backup.tar-other', 'gz'), 'gzip')
  assert.equal(supportedArchiveFormat('backup', 'tgz'), 'tar')
  assert.equal(supportedArchiveFormat('backup', 'rar'), null)
  assert.equal(archiveMimeType('说明.TXT'), 'text/plain')
  assert.equal(archiveMimeType('无扩展名'), 'application/octet-stream')
})
