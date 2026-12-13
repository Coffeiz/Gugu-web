import { useAdminStore } from '@/stores/admin'

export type UpdateStatus =
  | { mode: 'integrated_compose'; reason_code: 'manual_image_update' }
  | { mode: 'unknown'; reason_code: 'deployment_unrecognized' }

export async function readAdminUpdateStatus(): Promise<UpdateStatus> {
  const response = await useAdminStore().authFetch('/api/v1/admin/update/status')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { mode, reason_code } = await response.json()
  if (mode === 'integrated_compose' && reason_code === 'manual_image_update') return { mode, reason_code }
  if (mode === 'unknown' && reason_code === 'deployment_unrecognized') return { mode, reason_code }
  throw new Error('部署状态无效')
}
