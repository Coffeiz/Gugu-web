import { CompiledQuery, type Transaction } from 'kysely'
import type { Database } from '@gugu/core/data'
import type { ProjectRecord } from '@gugu/core'
import type { Pool, PoolClient } from 'pg'
import { withPostgresTransaction } from '../../../adapters/database/postgres-transaction.js'
import { enqueueScheduledTaskRagRebuild } from '../../scheduled-tasks/store.js'
import { recordForwardUndoOperation } from '../../undo/record.js'
import { projectTimestamp } from '../store.js'
import type {
  ProjectTrashEvent,
  ProjectTrashResourceChangedEvent,
  ProjectTrashRuntime,
  ProjectTrashTask,
  ProjectTrashTransaction,
  ProjectTrashUndoRecord,
} from '@gugu/core/project-trash'

type EventPublisher = (event: ProjectTrashResourceChangedEvent) => Promise<void>

const projectColumns = `id, user_id::text AS user_id, name, summary,
  contact_name AS client, contact_id, status, start_date, deadline, color, progress,
  stages_json, current_stage, priority, version, archived, done_at::text AS done_at,
  created_at::text AS created_at, updated_at::text AS updated_at,
  deleted_at::text AS deleted_at`

function recordProject(row: Record<string, unknown>): ProjectRecord {
  return {
    id: Number(row.id),
    user_id: String(row.user_id),
    name: String(row.name),
    summary: row.summary == null ? null : String(row.summary),
    contact_id: row.contact_id == null ? null : Number(row.contact_id), client: row.client == null ? null : String(row.client),
    status: String(row.status),
    start_date: row.start_date == null ? null : String(row.start_date),
    deadline: row.deadline == null ? null : String(row.deadline),
    color: String(row.color),
    progress: Number(row.progress),
    stages_json: String(row.stages_json),
    current_stage: row.current_stage == null ? null : String(row.current_stage),
    priority: row.priority == null ? null : String(row.priority),
    version: Number(row.version || 1),
    archived: Boolean(row.archived),
    done_at: projectTimestamp(row.done_at),
    created_at: projectTimestamp(row.created_at) ?? '',
    updated_at: projectTimestamp(row.updated_at) ?? '',
    deleted_at: projectTimestamp(row.deleted_at),
  }
}

function id(value: unknown) { return Number(value) }

function eventRow(row: Record<string, unknown>): ProjectTrashEvent {
  return {
    id: id(row.id), user_id: String(row.user_id), title: String(row.title), date: String(row.date),
    time: row.time == null ? null : String(row.time), end_time: row.end_time == null ? null : String(row.end_time),
    type: String(row.type), contact_id: row.contact_id == null ? null : Number(row.contact_id), client: row.client == null ? null : String(row.client),
    project_id: row.project_id == null ? null : id(row.project_id),
    description: row.description == null ? null : String(row.description),
    version: Number(row.version || 1), deleted_at: projectTimestamp(row.deleted_at),
  }
}

function taskRow(row: Record<string, unknown>): ProjectTrashTask {
  return {
    id: id(row.id), user_id: row.user_id == null ? null : String(row.user_id),
    event_id: row.event_id == null ? null : id(row.event_id), enabled: Boolean(row.enabled),
    name: String(row.name), payload: String(row.payload ?? ''), cron: String(row.cron),
    schedule_kind: String(row.schedule_kind ?? 'cron'), start_at: projectTimestamp(row.start_at),
    reminder_lead_minutes: row.reminder_lead_minutes == null ? null : id(row.reminder_lead_minutes),
    channels: String(row.channels ?? ''), delivery_targets: row.delivery_targets ?? null,
  }
}

function transactionAdapter(client: Pick<PoolClient, 'query'>, lockCascade = true): ProjectTrashTransaction {
  return {
    async getOwnedProject(ownerId, projectId) {
      const result = await client.query<Record<string, unknown>>(
        `SELECT ${projectColumns} FROM projects WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [projectId, ownerId],
      )
      return result.rows[0] ? recordProject(result.rows[0]) : null
    },

    async listProjectResources(ownerId, projectId, deletedAt) {
      const eventParams: unknown[] = [ownerId, projectId]
      const eventDelete = deletedAt === undefined ? 'deleted_at IS NULL' : 'deleted_at = $3::timestamptz'
      if (deletedAt !== undefined) eventParams.push(deletedAt)
      const eventsResult = await client.query<Record<string, unknown>>(
        `SELECT id, user_id::text AS user_id, title, date, time, end_time, type,
                contact_name AS client, contact_id, project_id, description, version,
                deleted_at::text AS deleted_at
         FROM calendar_events WHERE user_id = $1 AND project_id = $2 AND ${eventDelete} ORDER BY id ${lockCascade ? 'FOR UPDATE' : ''}`,
        eventParams,
      )
      const events = eventsResult.rows.map(eventRow)
      const eventIds = events.map((row) => row.id)
      const tasksResult = eventIds.length === 0
        ? { rows: [] as Record<string, unknown>[] }
        : await client.query<Record<string, unknown>>(
          `SELECT id, user_id::text AS user_id, event_id, enabled, name, payload, cron,
                  schedule_kind, start_at::text AS start_at, reminder_lead_minutes,
                  channels, delivery_targets
           FROM scheduled_tasks WHERE user_id = $1 AND event_id = ANY($2::integer[]) ORDER BY id ${lockCascade ? 'FOR UPDATE' : ''}`,
          [ownerId, eventIds],
        )
      return { files: [], events, tasks: tasksResult.rows.map(taskRow) }
    },

    async updateProject(ownerId, projectId, fields) {
      const result = await client.query<Record<string, unknown>>(
        `UPDATE projects SET deleted_at = $3::timestamptz, version = $4, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND user_id = $2 RETURNING ${projectColumns}`,
        [projectId, ownerId, fields.deleted_at, fields.version],
      )
      if (!result.rows[0]) throw new Error('项目删除状态更新失败')
      return recordProject(result.rows[0])
    },

    async updateFile() { throw new Error('项目文件由磁盘目录管理') },
    async updateEvent(ownerId, event) {
      await client.query(
        `UPDATE calendar_events SET deleted_at = $3::timestamptz, version = $4
         WHERE id = $1 AND user_id = $2`,
        [event.id, ownerId, event.deleted_at, event.version],
      )
    },

    async updateTask(ownerId, task) {
      await client.query(
        'UPDATE scheduled_tasks SET enabled = $3 WHERE id = $1 AND user_id = $2',
        [task.id, ownerId, task.enabled],
      )
      await enqueueScheduledTaskRagRebuild(client, ownerId, Number(task.id))
    },

    async recordUndo(record: ProjectTrashUndoRecord) {
      const context = record.contextId.trim().slice(0, 128)
      if (!context) return
      await recordForwardUndoOperation(client, {
        userId: record.userId,
        contextId: context,
        resource: 'projects',
        action: 'delete',
        targetRefs: record.targetRefs,
        beforeState: record.beforeState,
        afterState: record.afterState,
        baseVersions: record.baseVersions,
      })
    },
  }
}

/** PostgreSQL 项目软删/恢复与 Undo 共用单一事务；事件仅由 application 在提交后发布。 */
export function createPostgresProjectTrashRuntime(pool: Pool, publish: EventPublisher, readFileCount: (ownerId: string, projectId: number) => Promise<number>): ProjectTrashRuntime {
  return {
    async transaction<T>(work: (tx: ProjectTrashTransaction) => Promise<T>): Promise<T> {
      return withPostgresTransaction(pool, (client) => work(transactionAdapter(client)))
    },
    async getProjectFileCount(ownerId, projectId) {
      return readFileCount(ownerId, projectId)
    },
    publishResourceChanged: publish,
  }
}

/** Agent 必须借用外层 Core 收据事务，保持确认 claim、级联删除和 Undo 原子提交。 */
export function createBorrowedPostgresProjectTrashTransaction(tx: Transaction<Database>): ProjectTrashTransaction {
  const query = async <Row>(text: string, parameters: unknown[] = []) => {
    const result = await tx.getExecutor().executeQuery<Row>(CompiledQuery.raw(text, parameters))
    return { rows: result.rows, rowCount: Number(result.numAffectedRows ?? result.rows.length) }
  }
  return transactionAdapter({ query: query as PoolClient['query'] }, true)
}
