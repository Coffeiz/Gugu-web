/** 在可信入站阶段只标注一次，后续回放与整理复用同一引用。显示名不参与身份判定。 */
export function attributedQuote(body: string | null, name: unknown, self = false): string | null {
  const label = self ? '咕咕（自己）' : typeof name === 'string'
    ? Array.from(name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replaceAll('[', '［').replaceAll(']', '］').trim()).slice(0, 64).join('')
    : ''
  if (!label) return body
  const result = '发送者：' + label + (body ? '\n' + body : '')
  return Buffer.byteLength(result) <= 32_000 ? result : body
}
