import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { ExternalCalendarEvent, ExternalEventTime } from '@gugu/core/calendar'
import { DesktopError } from '../../../../core-host.js'

const execute = promisify(execFile)
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const time = (value: unknown): value is ExternalEventTime => record(value) &&
  (typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) ||
    typeof value.dateTime === 'string' && Number.isFinite(Date.parse(value.dateTime)) &&
    (value.timeZone === undefined || typeof value.timeZone === 'string'))
const source = (value: unknown): value is { id: string; label: string } =>
  record(value) && typeof value.id === 'string' && !!value.id && typeof value.label === 'string'
const event = (value: unknown): value is ExternalCalendarEvent => record(value) &&
  typeof value.id === 'string' && !!value.id && typeof value.title === 'string' &&
  (value.description === undefined || typeof value.description === 'string') &&
  (value.location === undefined || typeof value.location === 'string') && time(value.start) && time(value.end)

export function createDesktopEventKitBridge() {
  function executable() {
    const root = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath()
    return join(root, 'dist/native/calendar-bridge')
  }
  async function invoke<T>(valid: (value: unknown) => value is T, args: string[], signal: AbortSignal) {
    if (process.platform !== 'darwin') throw new DesktopError('invalid_request', '系统日历仅支持 macOS')
    let value: unknown
    try {
      const { stdout } = await execute(executable(), args, {
        signal, maxBuffer: 8 * 1024 * 1024, timeout: 90_000, encoding: 'utf8',
      })
      value = JSON.parse(stdout)
    } catch {
      signal.throwIfAborted()
      throw new DesktopError('storage_error', '无法读取系统日历')
    }
    if (value && typeof value === 'object' && 'error' in value && value.error === 'access_denied')
      throw new DesktopError('forbidden', '请在 macOS 系统设置中允许咕咕访问日历')
    if (!valid(value)) throw new DesktopError('storage_error', '系统日历响应无效')
    return value
  }
  return {
    watch(onChanged: () => void, onClose: () => void) {
      const child = spawn(executable(), ['watch'], { stdio: ['ignore', 'pipe', 'ignore'] })
      child.stdout.on('data', onChanged)
      child.once('error', () => {})
      child.once('close', onClose)
      return () => { child.kill() }
    },
    authorize: (signal: AbortSignal) => invoke(
      (value): value is { authorized: boolean } => record(value) && typeof value.authorized === 'boolean', ['authorize'], signal),
    calendars: (signal: AbortSignal) => invoke(
      (value): value is Array<{ id: string; label: string }> => Array.isArray(value) && value.every(source), ['calendars'], signal),
    events(calendarId: string, from: Date, to: Date, signal: AbortSignal) {
      const iso = (value: Date) => value.toISOString().replace(/\.\d{3}Z$/, 'Z')
      return invoke((value): value is ExternalCalendarEvent[] => Array.isArray(value) && value.length <= 20_000 && value.every(event),
        ['events', calendarId, iso(from), iso(to)], signal)
    },
  }
}
