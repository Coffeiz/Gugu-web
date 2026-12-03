export function cloudModelPresetId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^cloud_[0-9a-f]{20}_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(value)?.[1]
}

export function isCloudModelId(value: unknown): value is string {
  return cloudModelPresetId(value) !== undefined
}
