import { Client, type Pool } from 'pg'
import { setTimeout as sleep } from 'node:timers/promises'

const channel = 'gugu_scheduled_tasks_refresh'

/** 提交后只传 schema，任务状态由各 Worker 从自己的数据库重读。 */
export async function notifyScheduledTaskWorker(pool: Pool): Promise<void> {
  try { await pool.query('SELECT pg_notify($1, current_schema()::text)', [channel]) }
  catch { console.error('定时任务调度唤醒失败，将在下次协调时重读') }
}

export async function startScheduledTaskRefresh(connectionString: string, refresh: () => Promise<void>) {
  const controller = new AbortController()
  const { signal } = controller
  let ready!: () => void
  const initial = new Promise<void>(resolve => { ready = resolve })

  async function consume() {
    while (!signal.aborted) {
      // LISTEN 必须独占会话，不能占用业务池的最后一个连接。
      const client = new Client({ connectionString, connectionTimeoutMillis: 5000 })
      let disconnected = false
      let pending = false
      let wake: () => void = () => {}
      const stop = () => { disconnected = true; wake() }
      client.on('error', stop).on('end', stop)
      signal.addEventListener('abort', stop)
      try {
        await client.connect()
        const { rows } = await client.query('SELECT current_schema() AS name')
        client.on('notification', event => {
          if (event.channel === channel && event.payload === rows[0].name) { pending = true; wake() }
        })
        await client.query(`LISTEN ${channel}`)
        pending = true
        ready()
        while (!disconnected) {
          if (!pending) await new Promise<void>(resolve => { wake = resolve })
          if (disconnected) break
          pending = false
          try { await refresh() } catch { console.error('定时任务调度协调失败') }
        }
      } catch {
        // 定时协调仍可运行。
      } finally {
        ready()
        signal.removeEventListener('abort', stop)
        await client.end().catch(() => {})
      }
      if (!signal.aborted) {
        console.error('定时任务调度订阅中断，将重新连接')
        await sleep(1000, undefined, { signal }).catch(() => {})
      }
    }
  }

  const running = consume()
  await initial
  return async () => { controller.abort(); await running }
}
