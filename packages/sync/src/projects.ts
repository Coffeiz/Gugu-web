import { colors, projectFields } from '#fields'
import { createHash } from 'node:crypto'

import type { Pool, PoolClient } from 'pg'
import { enterpriseProjectLock } from '@gugu/sync/postgres'

import type { ProjectData, ProjectMutation } from '@gugu/sync/protocol'
type ChangeRow = { sync_id: string; project_id: number; version: number; operation: string; data: ProjectData | null; operated_at: Date | null }
type PushEntry = { mutation_id: string; status: string; replayed?: boolean; operation?: string; version?: number; code?: string; current?: unknown }
export function createProjectSyncStore(pool: Pool, options: {
  enterprise?: boolean
  canChangeProjectPath?: (db: PoolClient, owner: string, projectId: number) => Promise<boolean>
  onPush?: (db: PoolClient, owner: string, count: number) => Promise<unknown>
} = {}) {
  // 跨库不传本地 ID。名称变更时只绑定目标账号唯一精确匹配的联系人。
  const contactId = (name: string) => `(SELECT CASE WHEN count(*)=1 THEN min(c.id) END
    FROM public.clients c WHERE c.user_id=$1 AND c.name=${name})`
  const table = options.enterprise ? 'gugu_sync.project_sync_changes' : 'gugu_saas.project_sync_changes'
  const extraFields = Object.keys(projectFields).slice(2)
  const columns = 'name, summary, status, start_date, deadline, priority, archived, contact_name AS client, color, progress, stages_json, current_stage, done_at'
  const colorKeys = new Map<string, string>(Object.entries(colors).map(([key, value]) => [value, key]))
  function projectData(row: { stages_json: string; color: string; done_at: Date | null; name: string; status: string }) {
    const { stages_json, color, done_at, ...fields } = row
    return { ...fields, ...(fields.status === 'done' && done_at ? { done_at: done_at.toISOString() } : {}), color: colorKeys.get(color) ?? null, stages: JSON.parse(stages_json) }
  }

  function snapshot(row: ChangeRow) {
    return {
      sync_id: row.sync_id,
      project_id: row.project_id,
      version: row.version,
      operation: row.operation,
      data: row.operation === 'delete' ? null : row.data,
      ...(row.operation === 'delete' ? { deleted_at: row.operated_at ?? null, deleted_data: row.data } : {}),
      operated_at: row.operated_at ?? null,
    }
  }

  async function pushProjects(owner: string, mutations: ProjectMutation[], desktop = false) {
    const db = await pool.connect()
    try {
      await db.query('BEGIN')
      if (options.enterprise) {
        await db.query('SELECT pg_advisory_xact_lock($1)', [enterpriseProjectLock])
        await db.query("SELECT set_config('gugu_sync.applying', '1', true)")
      }
      // 同一账号的提交与游标分配串行，避免拉取跳过仍未提交的变更。
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['saas-project-sync:' + owner])
      const results: PushEntry[] = []
      for (const mutation of mutations) {
        const { mutation_id, sync_id, base_version, operation, data: activeData, deleted_data, restore, operated_at } = mutation
        const data = deleted_data ?? activeData
        const fingerprint = createHash('sha256').update(JSON.stringify([sync_id, base_version, operation, data?.name, ...(data?.summary === undefined ? [] : [data.summary]), ...(restore ? [true] : []), ...(deleted_data ? ['initial_tombstone'] : []), ...(operated_at ? [operated_at] : []), ...extraFields.filter(key => Object.hasOwn(data ?? {}, key)).map(key => [key, data?.[key as keyof ProjectData]])])).digest('hex')
        const { rows: [receipt] } = await db.query(
          `SELECT * FROM ${table} WHERE owner_id=$1 AND mutation_id=$2`, [owner, mutation_id],
        )
        if (receipt) {
          results.push(receipt.fingerprint === fingerprint
            ? { mutation_id, status: 'applied', replayed: true, ...snapshot(receipt) }
            : { mutation_id, status: 'conflict', code: 'mutation_id_reused' })
          continue
        }

        const { rows: [current] } = await db.query(
          `SELECT * FROM ${table} WHERE owner_id=$1 AND sync_id=$2 ORDER BY version DESC LIMIT 1`, [owner, sync_id],
        )
        // 使用原始操作时间比较离线写入，未来时间以服务器收到请求的时间为上限。
        const now = Date.now()
        const operationTime = new Date(operated_at ? Math.min(Date.parse(operated_at), now) : now)
        const currentVersion = current?.version ?? 0
        const deleted = current?.operation === 'delete'
        const stale = currentVersion !== base_version
        const hasOrder = Boolean(operated_at && current?.operated_at)
        const older = stale && hasOrder && operationTime.getTime() < current.operated_at.getTime()
        const winsConcurrent = hasOrder && base_version > 0 && base_version < currentVersion &&
          operationTime.getTime() > current.operated_at.getTime()
        if (older || (stale && !winsConcurrent) || (!stale && deleted !== (restore === true)) ||
          (!current && operation === 'delete' && !deleted_data)) {
          results.push({ mutation_id, status: 'conflict', ...(older ? { code: 'superseded' } : {}), current: current ? snapshot(current) : null })
          continue
        }

        // 已读取当前版本的因果后续操作有效，设备慢钟不能让其排序时间倒退。
        const settledTime = current?.operated_at && current.operated_at > operationTime ? current.operated_at : operationTime
        const next: Partial<ProjectData> = { ...current?.data, ...data }
        if (data && next.start_date && next.deadline && next.start_date > next.deadline) {
          results.push({ mutation_id, status: 'conflict', code: 'invalid_date_range' })
          continue
        }
        if (data && next.current_stage != null &&
            !next.stages?.some(stage => stage.key === next.current_stage)) {
          results.push({ mutation_id, status: 'conflict', code: 'invalid_current_stage' })
          continue
        }
        // WebHost 的附件目录依赖名称和起始日期，现有附件留在宿主维护。
        if (current && options.canChangeProjectPath &&
            (restore || ((operation === 'delete' || next.name !== current.data?.name ||
              next.start_date !== current.data?.start_date) &&
              !await options.canChangeProjectPath(db, owner, current.project_id)))) {
          results.push({ mutation_id, status: 'conflict', code: 'project_storage_requires_host' })
          continue
        }
        const stored: Partial<ProjectData> = data ? { ...data } : {}
        if (Object.hasOwn(stored, 'color') && stored.color !== null) stored.color = stored.color ? colors[stored.color as keyof typeof colors] : null
        const version = currentVersion + 1
        let projectId = current?.project_id
        let persisted
        if (projectId) {
          const updated = await db.query(
            `UPDATE public.projects SET name=coalesce($3,name), summary=CASE WHEN $7 THEN $8 ELSE summary END, deleted_at=CASE WHEN $4 THEN $11::timestamptz WHEN $9 THEN NULL ELSE deleted_at END, version=$5, updated_at=now(), status=coalesce($10::jsonb->>'status',status),
             start_date=CASE WHEN $10::jsonb ? 'start_date' THEN $10::jsonb->>'start_date' ELSE start_date END,
             deadline=CASE WHEN $10::jsonb ? 'deadline' THEN $10::jsonb->>'deadline' ELSE deadline END,
             priority=CASE WHEN $10::jsonb ? 'priority' THEN $10::jsonb->>'priority' ELSE priority END,
             archived=coalesce(($10::jsonb->>'archived')::boolean,archived),
             ${options.enterprise ? `contact_id=CASE WHEN $10::jsonb ? 'client' AND contact_name IS DISTINCT FROM ($10::jsonb->>'client')
               THEN ${contactId("($10::jsonb->>'client')")} ELSE contact_id END,` : ''}
             contact_name=CASE WHEN $10::jsonb ? 'client' THEN $10::jsonb->>'client' ELSE contact_name END,
             color=CASE WHEN $10::jsonb ? 'color' THEN $10::jsonb->>'color' ELSE color END,
             progress=coalesce(($10::jsonb->>'progress')::integer,progress),
             stages_json=coalesce($10::jsonb->>'stages',stages_json),
             current_stage=CASE WHEN $10::jsonb ? 'current_stage' THEN $10::jsonb->>'current_stage' ELSE current_stage END,
             done_at=CASE $10::jsonb->>'status' WHEN 'done' THEN coalesce(($10::jsonb->>'done_at')::timestamptz,done_at,now()) WHEN 'active' THEN NULL WHEN 'pending' THEN NULL ELSE done_at END
             WHERE user_id=$1 AND id=$2 AND (deleted_at IS NOT NULL)=$9 AND version=$6 RETURNING ${columns}`,
            [owner, projectId, data?.name ?? null, operation === 'delete', version, currentVersion, Object.hasOwn(data ?? {}, 'summary'), data?.summary ?? null, deleted, stored, settledTime],
          )
          if (!updated.rowCount) {
            results.push({ mutation_id, status: 'conflict', code: 'project_changed' })
            continue
          }
          persisted = updated.rows[0]
        } else {
          if (!data) throw new Error('缺少初始项目快照')
        const { rows: [created] } = await db.query(
            `INSERT INTO public.projects(user_id,name,summary,status,start_date,deadline,priority,progress,stages_json,contact_name,${options.enterprise ? 'contact_id,' : ''}color,current_stage,version,archived,done_at,created_at,updated_at,deleted_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$9,$10,$11,${options.enterprise ? contactId('$11::varchar') + ',' : ''}$12,$13,1,$8,CASE WHEN $4::varchar='done' THEN coalesce($15::timestamptz,now()) END,now(),now(),$14)
             RETURNING id, ${columns}`,
            [owner, data.name, data.summary ?? null, data.status ?? 'pending', data.start_date ?? null,
              data.deadline ?? null, data.priority ?? null, data.archived ?? false, data.progress ?? 0, JSON.stringify(data.stages ?? []),
              data.client ?? null, stored.color ?? null, data.current_stage ?? null, operation === 'delete' ? settledTime : null, data.done_at ?? null],
          )
          const { id, ...fields } = created
          projectId = id
          persisted = fields
        }
        const payload = projectData(persisted)
        await db.query(
          `INSERT INTO ${table}(owner_id,sync_id,mutation_id,project_id,version,fingerprint,operation,data,operated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [owner, sync_id, mutation_id, projectId, version, fingerprint, operation, payload, settledTime],
        )
        results.push({ mutation_id, status: 'applied', ...snapshot({
          sync_id, project_id: projectId, version, operation, data: payload, operated_at: settledTime,
        }) })
      }
      if (desktop) {
        const applied = results.filter(item => item.status === 'applied' && !item.replayed).length
        await options.onPush?.(db, owner, applied)
      }
      await db.query('COMMIT')
      return { results }
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    } finally {
      db.release()
    }
  }

  async function pullProjects(owner: string, cursor: string, limit: number) {
    const { rows } = await pool.query(
      `SELECT cursor,sync_id,project_id,version,operation,data,operated_at FROM ${table} WHERE owner_id=$1 AND cursor>$2 ORDER BY cursor LIMIT $3`,
      [owner, cursor, limit + 1],
    )
    const changes = rows.slice(0, limit).map(row => ({ cursor: row.cursor, ...snapshot(row) }))
    return { changes, next_cursor: changes.at(-1)?.cursor ?? cursor, has_more: rows.length > limit }
  }

  // 回收站以项目表的实际删除时间为准，变更流水只提供恢复所需的同步标识和版本。
  async function listDeletedProjects(owner: string) {
    const { rows } = await pool.query(
      `SELECT c.sync_id, p.id AS project_id, c.version, c.operation, c.operated_at, p.deleted_at,
         p.name, p.summary, p.status, p.start_date, p.deadline, p.priority, p.archived,
         p.contact_name AS client, p.color, p.progress, p.stages_json, p.current_stage, p.done_at
       FROM public.projects p
       JOIN LATERAL (
         SELECT sync_id, version, operation, operated_at FROM ${table}
         WHERE owner_id = p.user_id AND project_id = p.id
         ORDER BY version DESC LIMIT 1
       ) c ON c.operation = 'delete' AND c.version = p.version
       WHERE p.user_id = $1 AND p.deleted_at >= now() - interval '30 days'
       ORDER BY p.deleted_at DESC, p.id DESC`,
      [owner],
    )
    return { projects: rows.map(({ sync_id, project_id, version, operation, operated_at, deleted_at, ...fields }) => ({
      ...snapshot({ sync_id, project_id, version, operation, operated_at, data: projectData(fields) }),
      deleted_at,
    })) }
  }
  return { pushProjects, pullProjects, listDeletedProjects }
}
