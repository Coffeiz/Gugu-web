import { useAdminStore } from '@/stores/admin'

type DeltaTask = { id: string; phase: 'ready' | 'running' | 'done' | 'failed'; bytes: number; size: number }
export type UpdateStatus =
  | { mode: 'standalone'; task: DeltaTask }
  | { mode: 'standalone'; reason_code: 'manual_image_update' }
  | { mode: 'unknown'; reason_code: 'deployment_unrecognized' }

export async function readAdminUpdateStatus(): Promise<UpdateStatus> {
  const response = await useAdminStore().authFetch('/api/v1/admin/update/status')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { mode, reason_code, capability, task } = await response.json()
  if (mode === 'standalone' && capability === 'delta' && typeof task?.id === 'string'
    && /^[a-f0-9]{64}$/.test(task.id) && ['ready', 'running', 'done', 'failed'].includes(task.phase)
    && Number.isSafeInteger(task.bytes) && task.bytes > 0 && Number.isSafeInteger(task.size) && task.size > 0)
    return { mode, task }
  if (mode === 'standalone' && reason_code === 'manual_image_update') return { mode, reason_code }
  if (mode === 'unknown' && reason_code === 'deployment_unrecognized') return { mode, reason_code }
  throw new Error('部署状态无效')
}

export async function startAdminUpdate(id: string) {
  const response = await useAdminStore().authFetch('/api/v1/admin/update/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
  })
  if (response.status !== 202) throw new Error('更新未确认')
}
