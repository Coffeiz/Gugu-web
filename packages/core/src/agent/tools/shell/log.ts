import { redactToolCredentials } from '@gugu/model-gateway/redaction'
import { StringDecoder } from 'node:string_decoder'
import { stripVTControlCharacters } from 'node:util'

export type Stream = 'stdout' | 'stderr'
type Entry = [Stream, string]

function clean(text: string) {
  return redactToolCredentials(stripVTControlCharacters(text))
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '[已隐藏]')
    .replace(
      /(?:authorization|bearer|password|passwd|cookie|secret|token|api[_-]?key|密码|密钥)["']?\s*[:= ]+[^\r\n]*|(?:sk-|ghp_|github_pat_)[\w-]+/gi,
      '[已隐藏]',
    )
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/]*@/gi, '$1[已隐藏]@')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
}

export class ShellLog {
  private decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') }
  private rows: Entry[] = []
  private head = 0
  bytes = 0
  truncated = false
  progress: number | null = null
  append(stream: Stream, chunk: Buffer) {
    const text = this.decoders[stream].write(chunk)
    if (!text) return
    const match = /(?:^|[\s[])(100|\d{1,2})\s*%/.exec(text.slice(-2048))
    if (match) this.progress = Number(match[1])
    const last = this.rows.at(-1)
    if (last && last[0] === stream && last[1].length < 8192) last[1] += text
    else this.rows.push([stream, text])
    this.bytes += Buffer.byteLength(text)
    while (this.bytes > 10 * 1024 * 1024 || this.rows.length - this.head > 32768) {
      this.truncated = true
      this.bytes -= Buffer.byteLength(this.rows[this.head]![1])
      delete this.rows[this.head++]
    }
    if (this.head > 4096) {
      this.rows = this.rows.slice(this.head)
      this.head = 0
    }
  }
  snapshot() {
    return { rows: this.rows.slice(this.head), progress: this.progress }
  }
}
export function logText(rows: Entry[], input: { stream?: Stream | 'both' }) {
  const selected = (stream: Stream) =>
    clean(
      rows
        .filter(([name]) => name === stream)
        .map(([, text]) => text)
        .join(''),
    )
  return !input.stream || input.stream === 'both' ? clean(rows.map(([, text]) => text).join('')) : selected(input.stream)
}
export function readLog(rows: Entry[], input: { stream?: Stream | 'both'; offset?: number; tail_chars?: number }) {
  return pageLog(logText(rows, input), input)
}
export function pageLog(text: string, input: { offset?: number; tail_chars?: number }) {
  const length = input.tail_chars ?? 4000
  const start = Math.min(text.length, input.offset ?? Math.max(0, text.length - length))
  const content = text.slice(start, start + length)
  return { content, offset: start, next_offset: start + content.length, has_more: start + content.length < text.length }
}
