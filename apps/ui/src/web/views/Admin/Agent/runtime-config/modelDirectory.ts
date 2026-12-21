import { useAdminStore } from '@/stores/admin'

type ModelDirectoryInput = {
  provider: string
  base_url: string
  api_key: string
  api_format?: string
  local_runtime?: string
  preset_id?: string
}

export async function readAdminModelDirectory(
  admin: Pick<ReturnType<typeof useAdminStore>, 'authFetch'>,
  input: ModelDirectoryInput,
  errorMessage: string,
  savedLlmPreset?: string | number,
): Promise<string[]> {
  const base = '/api/v1/admin/agent/llm-presets'
  const response = savedLlmPreset !== undefined
    ? await admin.authFetch(`${base}/${encodeURIComponent(savedLlmPreset)}/models`)
    : await admin.authFetch(`${base}/models-preview`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.detail || data.error || errorMessage)
  return Array.isArray(data.models) ? data.models : []
}
