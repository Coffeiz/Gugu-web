/** Web 与桌面共用的请求和响应类型。仅保留 UI 实际消费的字段，随共享服务契约更新。 */
export type EventResponse = {
  id: number
  title: string
  date: string
  time?: string | null
  endTime?: string | null
  type: string
  contact_id?: number | null
  client: string | null
  projectId: number | null
  description?: string | null
  version: number
}

export type EventCreate = {
  title: string
  date: string
  time?: string | null
  endTime?: string | null
  type: string
  contact_id?: number | null
  client?: string | null
  projectId?: number | null
  description?: string | null
}

export type EventUpdate = {
  title?: string | null
  date?: string | null
  time?: string | null
  endTime?: string | null
  type?: string | null
  contact_id?: number | null
  client?: string | null
  projectId?: number | null
  description?: string | null
  version: number
}

export type FileCopyBody = {
  projectId?: number | null
  workspaceDirectoryId?: number | null
  onConflict: string
  overwriteFilePath?: string | null
}

export type FileResponse = {
  filePath: string
  folderPath?: string | null
  displayName: string
  ext: string
  space: string
  workspaceDirectoryId?: number | null
  projectId: number | null
  projectName: string | null
  projectColor: string | null
  stageName: string
  mindMapId: number | null
  size: string
  sizeBytes: number
  mimeType: string | null
  createdAt: string
  deletedAt?: string | null
  imgWidth?: number | null
  imgHeight?: number | null
  version: number
}

export type FileUpdate = {
  version: number
  displayName?: string | null
  ext?: string | null
  stageName?: string | null
  projectId?: number | null
  workspaceDirectoryId?: number | null
}

export type PreferencesResponse = {
  locale?: ('zh-CN' | 'ja-JP' | 'en-US') | null
  theme: 'light' | 'dark' | 'system'
  themeFamily: 'glass' | 'mono'
  palette: 'cafe' | 'neutral' | 'red' | 'blue' | 'green'
  lastStages: string[]
  stageTemplates: Record<string, unknown>[]
  customReplyStyle?: string | null
  customReplyStyleEnabled: boolean
  pmStagesExpanded: boolean
  calendarWeekStart: string
  defaultView: string
  shellEnabled: boolean
  shellSystemEnabled: boolean
  shellDangerousEnabled: boolean
  automaticModeEnabled: boolean
  decisionGuardEnabled: boolean
  imToolDisplayMode: 'off' | 'all' | 'slow_only'
  showIntermediateReplies: boolean
  toolInjectionMode: string
  personalityPreference?: string | null
  personalityPreferenceEnabled: boolean
  groupPersonalityPreference?: string | null
  groupPersonalityPreferenceEnabled: boolean
  personalityPreferenceRevision: number
  personalityPreferenceUpdatedAt?: string | null
  personalityPreferenceAvailable: boolean
  emailChangeEnabled: boolean
  calendarDoneMode?: 'done' | 'deadline'
  timezone?: string | null
}

export type PreferencesUpdate = {
  locale?: ('zh-CN' | 'ja-JP' | 'en-US') | null
  theme?: ('light' | 'dark' | 'system') | null
  themeFamily?: ('glass' | 'mono') | null
  palette?: ('cafe' | 'neutral' | 'red' | 'blue' | 'green') | null
  lastStages?: string[] | null
  stageTemplates?: Record<string, unknown>[] | null
  customReplyStyleEnabled?: boolean | null
  pmStagesExpanded?: boolean | null
  calendarWeekStart?: string | null
  defaultView?: string | null
  shellEnabled?: boolean | null
  shellSystemEnabled?: boolean | null
  shellDangerousEnabled?: boolean | null
  automaticModeEnabled?: boolean | null
  decisionGuardEnabled?: boolean | null
  imToolDisplayMode?: ('off' | 'all' | 'slow_only') | null
  showIntermediateReplies?: boolean | null
  toolInjectionMode?: string | null
  personalityPreference?: string | null
  personalityPreferenceEnabled?: boolean | null
  groupPersonalityPreference?: string | null
  groupPersonalityPreferenceEnabled?: boolean | null
  calendarDoneMode?: 'done' | 'deadline'
}

export type ProjectCreate = {
  name: string
  contact_id?: number | null
  client?: string | null
  status: 'pending' | 'active' | 'done'
  startDate?: string | null
  deadline?: string | null
  color: string
  stages: Record<string, unknown>[]
  currentStage?: string | null
  progress: number
}

export type ProjectResponse = {
  id: number
  name: string
  contact_id?: number | null
  client: string | null
  status: string
  startDate: string | null
  deadline: string | null
  color: string
  progress: number
  stages: Record<string, unknown>[]
  currentStage: string | null
  archived: boolean
  priority?: string | null
  version: number
  doneAt?: string | null
  updatedAt?: string | null
  deletedAt?: string | null
  createdAt: string
  fileCount?: number | null
}

export type ProjectUpdate = {
  name?: string | null
  contact_id?: number | null
  client?: string | null
  status?: ('pending' | 'active' | 'done') | null
  startDate?: string | null
  deadline?: string | null
  color?: string | null
  progress?: number | null
  stages?: Record<string, unknown>[] | null
  currentStage?: string | null
  archived?: boolean | null
  priority?: ('high' | 'medium' | 'low') | null
  version?: number | null
}

export type TestNotify = {
  channels: string[]
  name: string
  qq_delivery?: Record<string, unknown> | null
  im_delivery?: Record<string, Record<string, unknown>> | null
}

export type UserResponse = {
  id: string
  username: string
  displayName?: string | null
  email: string
  isActive: boolean
  avatarUrl?: string | null
  createdAt: string
  imChannels: string[]
  timezone?: string | null
  emailSubscribed: boolean
}
