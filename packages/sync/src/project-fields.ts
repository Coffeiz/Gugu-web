function date(value: unknown) {
  if (value === null) return true
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value + 'T')
}

function shortText(value: unknown): value is string {
  return typeof value === 'string' && [...value].length <= 200 && !value.includes(String.fromCharCode(0))
}

export const colors = Object.freeze({
  amber: 'linear-gradient(135deg,#c8aa72,#b88060)',
  sage: 'linear-gradient(135deg,#8fbe8b,#7ab8a8)',
  teal: 'linear-gradient(135deg,#7ab8a8,#7ab8c8)',
  sky: 'linear-gradient(135deg,#7ab8c8,#7b7fb2)',
  indigo: 'linear-gradient(135deg,#5e73b2,#7b7fb2)',
  lavender: 'linear-gradient(135deg,#7b7fb2,#c4afc8)',
  rose: 'linear-gradient(135deg,#c4afc8,#b07090)',
})

function identifier(value: unknown) {
  return shortText(value) && value.trim() !== '' && [...value].length <= 100
}

function unique(set: Set<unknown>, value: unknown) {
  if (set.has(value)) return false
  set.add(value)
  return true
}

function stages(value: unknown) {
  if (!Array.isArray(value)) return false
  const keys = new Set()
  const ids = new Set()
  return value.every(stage => stage && identifier(stage.key) && unique(keys, stage.key) &&
    shortText(stage.label) && stage.label.trim() && Array.isArray(stage.todos) &&
    stage.todos.every((todo: Record<string, unknown> | null) => todo && identifier(todo.id) && unique(ids, todo.id) &&
      typeof todo.text === 'string' && typeof todo.done === 'boolean' &&
      Object.keys(todo).every(key => ['id', 'text', 'done'].includes(key))) &&
    Object.keys(stage).every(key => ['key', 'label', 'todos'].includes(key)))
}

export const projectFields: Readonly<Record<string, (value: unknown) => boolean>> = Object.freeze({
  name: value => shortText(value) && value.trim() !== '',
  summary: value => value === null || shortText(value),
  status: value => typeof value === 'string' && ['pending', 'active', 'done'].includes(value),
  start_date: date,
  deadline: date,
  priority: value => value === null || (typeof value === 'string' && ['low', 'medium', 'high'].includes(value)),
  client: value => value === null || shortText(value),
  color: value => value === null || typeof value === 'string' && Object.hasOwn(colors, value),
  progress: value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100,
  stages,
  current_stage: value => value === null || identifier(value),
  done_at: value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value) &&
    !value.startsWith('0000') && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
  archived: value => typeof value === 'boolean',
})

export function validProjectData(data: unknown) {
  return !!data && typeof data === 'object' && !Array.isArray(data) &&
    projectFields.name!((data as Record<string, unknown>).name) && Object.entries(data).every(([key, value]) =>
      Object.hasOwn(projectFields, key) && projectFields[key]!(value))
}
