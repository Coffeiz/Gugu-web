export const fileLibraryStateKeys = {
  webPath: 'files_nav_path',
  desktopPath: 'desktop_files_nav_path',
  expanded: 'files_expanded_paths',
} as const

export function readFileLibraryState(key: string): unknown {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') }
  catch { return null }
}

export function saveFileLibraryState(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)) } catch {}
}

export function readFileLibraryPath<T>(key: string, valid: (entry: unknown) => entry is T): T[] {
  const path = readFileLibraryState(key)
  return Array.isArray(path) && path.every(valid) ? path : []
}

export function readExpandedFilePaths(location: string): Set<string> {
  const saved = readFileLibraryState(fileLibraryStateKeys.expanded)
  const paths = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[location] : undefined
  return new Set(Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string') : [])
}

export function saveExpandedFilePaths(location: string, paths: ReadonlySet<string>) {
  const key = fileLibraryStateKeys.expanded
  const saved = readFileLibraryState(key)
  const entries = saved && typeof saved === 'object' ? Object.entries(saved) : []
  const otherLocations = entries.filter(([id]) => id !== location)
  if (paths.size) otherLocations.push([location, [...paths]])
  saveFileLibraryState(key, Object.fromEntries(otherLocations))
}
