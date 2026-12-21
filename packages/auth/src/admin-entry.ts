/** Common policy for WebHost and SaaS. The default preserves direct sign-in. */
export const DEFAULT_ADMIN_ENTRY = '/admin'
export const ADMIN_ENTRY_TTL = 900
const candidate = /^\/[A-Za-z0-9_-]{16,128}$/

export function adminEntryPath(value?: string): string {
  if (!value) return DEFAULT_ADMIN_ENTRY
  // Accept the old slash-prefixed setting as well as the normalized host path.
  const path = value.startsWith('/') ? value : '/' + value
  if (path !== DEFAULT_ADMIN_ENTRY && !candidate.test(path))
    throw Error('ADMIN_SECURITY_PATH 请填写 admin 或 16–128 位字母、数字、下划线或短横线，无需斜杠')
  return path
}

export function createAdminEntry(
  value: string | undefined,
  timingSafeEqual: (left: Uint8Array, right: Uint8Array) => boolean,
  now: () => number = () => Date.now(),
) {
  const path = adminEntryPath(value)
  const enabled = path !== DEFAULT_ADMIN_ENTRY
  const expected = new TextEncoder().encode(path)
  const tickets = new Map<string, number>()
  const ticket = (cookie?: string) =>
    /(?:^|;\s*)gugu_admin_entry=([A-Za-z0-9_-]{43})(?:;|$)/.exec(cookie ?? '')?.[1] ?? ''

  return {
    enabled,
    sessionScope: enabled ? path : '',
    issue(input: unknown): string | undefined {
      if (!enabled || typeof input !== 'string' || !candidate.test(input)) return
      const bytes = new TextEncoder().encode(input)
      if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) return
      const time = now()
      for (const [key, expiry] of tickets) if (expiry <= time) tickets.delete(key)
      if (tickets.size >= 128) tickets.delete(tickets.keys().next().value!)
      const random = crypto.getRandomValues(new Uint8Array(32))
      const token = btoa(String.fromCharCode(...random)).replaceAll('+', '-').replaceAll('/', '_').slice(0, 43)
      tickets.set(token, time + ADMIN_ENTRY_TTL * 1000)
      return token
    },
    allows(cookie?: string) {
      return !enabled || (tickets.get(ticket(cookie)) ?? 0) > now()
    },
    revoke(cookie?: string) {
      tickets.delete(ticket(cookie))
    },
  }
}
