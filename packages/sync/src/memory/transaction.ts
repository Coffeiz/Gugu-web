import type { Pool, PoolClient } from 'pg'

/** 设备授权变化和账号增量写入使用同一把事务锁。 */
export async function memoryTransaction<T>(pool: Pool, owner: string, operation: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('gugu-memory-sync:' || $1,0))", [owner])
    const result = await operation(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

export async function memoryDeviceAuthorized(db: Pick<PoolClient, 'query'>, owner: string, device?: string) {
  const values = device === undefined ? [owner] : [owner, device]
  const result = await db.query('SELECT 1 FROM gugu_sync.memory_devices WHERE owner_id=$1'
    + (device === undefined ? '' : ' AND device_id=$2') + ' LIMIT 1', values)
  return Boolean(result.rowCount)
}
