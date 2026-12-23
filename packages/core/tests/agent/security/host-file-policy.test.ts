import { describe, expect, it } from 'vitest'
import { classifyHostFilePath } from '../../../src/agent/security/host-file-policy.js'

describe('host-file-policy', () => {
  it('区分文件库、宿主机绝对路径与无效路径，不对敏感路径额外拦截', () => {
    expect(classifyHostFilePath('/personal/report.pdf')).toBe('library')
    expect(classifyHostFilePath('/project/demo #1/notes.md')).toBe('library')
    expect(classifyHostFilePath('/workspace/app/index.ts')).toBe('library')

    expect(classifyHostFilePath('/tmp/report.pdf')).toBe('host')
    expect(classifyHostFilePath('/Users/example/Desktop/plan.pdf')).toBe('host')
    expect(classifyHostFilePath('/Users/example/.ssh/id_rsa')).toBe('host')
    expect(classifyHostFilePath('/tmp/.env')).toBe('host')
    expect(classifyHostFilePath('/tmp/config.override.json')).toBe('host')
    expect(classifyHostFilePath('/tmp/app.sqlite')).toBe('host')

    expect(classifyHostFilePath('')).toBe('invalid')
    expect(classifyHostFilePath('relative/file.txt')).toBe('invalid')
    expect(classifyHostFilePath('/tmp/bad\u0000.txt')).toBe('invalid')
    expect(classifyHostFilePath('/tmp/bad\u202e.txt')).toBe('invalid')
  })
})
