import { parseWebImage, type ReleaseInfo } from '@gugu/updater'
import { parseDeltaState, type DeltaState } from '@gugu/updater/contracts'
import { useAdminStore } from '@/stores/admin'

export type UpdateStatus =
  | { mode: 'standalone'; task: DeltaState }
  | { mode: 'standalone'; reason_code: 'manual_image_update' }
  | { mode: 'unknown'; reason_code: 'deployment_unrecognized' }

export async function readAdminUpdateStatus(): Promise<UpdateStatus> {
  const response = await useAdminStore().authFetch('/api/v1/admin/update/status')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { mode, reason_code, capability, task } = await response.json()
  if (mode === 'standalone' && capability === 'delta')
    return { mode, task: parseDeltaState(task) }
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

export interface ReleaseStatus {
  current: string
  platform?: string
  state: 'disabled' | 'current' | 'available' | 'failed'
  candidate?: ReleaseInfo | null
}

export async function readReleaseStatus(refresh: boolean): Promise<ReleaseStatus> {
  const response = await useAdminStore().authFetch('/api/v1/admin/update/release' + (refresh ? '?refresh=1' : ''))
  if (!response.ok) throw Error('版本查询失败')
  const data: ReleaseStatus = await response.json()
  if (data.candidate?.image) {
    data.candidate.image = parseWebImage(data.candidate.image)
  } else if (data.candidate) {
    const url = new URL(data.candidate.download_url)
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('下载地址无效')
  }
  return data
}
