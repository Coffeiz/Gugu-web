/** 只改展示副本，避免重排查询参数或改变请求签名。 */
export function redactQueryCredentials(text: string): string {
  return text.replace(/([?&])([^?&=#\s"'<>]+)=([^&#\s"'<>]+)/gu, (field, separator: string, key: string) => {
    const name = new URLSearchParams(key + '=').keys().next().value
    return name && /^(?:(?:ac|access[_-]?)?token|api[_-]?key|secret|authorization|sig(?:nature)?|sign|x-(?:amz|goog)-(?:signature|security-token|credential))$/iu.test(name)
      ? separator + key + '=‹密钥已隐藏›' : field
  })
}

export function redactToolCredentials(text: string): string {
  return redactQueryCredentials(text)
    .replace(/\b(?:postgres(?:ql)?|redis|rediss|mysql|mongodb):\/\/[^\s'"]+/gi, '‹连接串已隐藏›')
    .replace(/\b(?:sk-[A-Za-z0-9]{16,}|(?:api[_-]?key|token|secret|bearer)["'=:\s]+[A-Za-z0-9._-]{12,})/gi, '‹密钥已隐藏›')
}

/** 公共错误出口使用固定处理顺序，不用于正常业务正文。 */
export function redactToolError(text: string, keepPaths = false): string {
  const clean = redactToolCredentials(text)
  const message = keepPaths ? clean : clean
    .replace(/(?:\.{0,2}\/)?(?:uploads|\.agent|\.thumbs|\.chat_attachments|\.chat_staging)\/[^\s'"]*|\/(?:home|opt|Users|var|etc|root|tmp|private)\/[^\s'"]*/g, '‹路径已隐藏›')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '‹id已隐藏›')
  return message.replace(/\n?\s*File "[^"]+", line \d+[^\n]*(?:\n\s+[^\n]+)?/g, '')
    .trim()
}
