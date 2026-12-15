import { sql, type QueryExecutorProvider } from 'kysely'
import { CoreError } from '../contracts/index.js'

type Candidate = { id: number; name: string }
export class ContactLinkError extends CoreError {
  readonly candidates: Candidate[]
  constructor(candidates: Candidate[] = []) {
    super('invalid_request', candidates.length
      ? '联系人未唯一精确匹配，请让用户确认候选后传 contact_id。'
      : '联系人不存在，请核对联系人或询问用户是否新建。未经确认不要创建或省略联系人。')
    this.candidates = candidates
  }
  result() { return { error: this.message, candidates: this.candidates } }
}

export function contactFields(input: { contact_id?: unknown; contact_query?: unknown; client?: unknown }) {
  const { contact_id, contact_query, client } = input
  if ([contact_id, contact_query, client].filter(v => v !== undefined).length > 1)
    throw new CoreError('invalid_request', '联系人只允许指定一个字段')
  if (contact_id !== undefined) {
    if (contact_id !== null && (typeof contact_id !== 'number' || !Number.isSafeInteger(contact_id) || contact_id <= 0))
      throw new CoreError('invalid_request', '联系人 ID 无效')
    return { contact_id }
  }
  if (contact_query !== undefined) {
    if (typeof contact_query !== 'string' || !contact_query.trim()) throw new CoreError('invalid_request', '联系人查询不能为空')
    return { client: contact_query.trim() }
  }
  return client === undefined ? {} : { client }
}

/** 名称只作展示快照。导入和跨库同步允许保留没有唯一匹配的旧名称。 */
export async function resolveContactLink(db: QueryExecutorProvider, owner: string, backend: 'sqlite' | 'postgres',
  fields: { contact_id?: unknown; client?: unknown }, historical = false) {
  return matchContact(fields, async (id, name, fuzzy) => {
    const condition = id != null ? sql`id=${id}` : fuzzy
      ? sql`lower(name) LIKE lower(${name}) ESCAPE '!'` : sql`name=${name}`
    const lock = backend === 'postgres' ? sql`FOR SHARE` : sql``
    return (await sql<Candidate>`SELECT id,name FROM clients WHERE user_id=${owner} AND ${condition} ORDER BY id LIMIT 10 ${lock}`.execute(db)).rows
  }, historical)
}

export async function matchContact(fields: { contact_id?: unknown; client?: unknown },
  lookup: (id: number | null, name: string, fuzzy: boolean) => Promise<Candidate[]>, historical = false) {
  const { contact_id, client } = fields
  if (contact_id != null && (typeof contact_id !== 'number' || !Number.isSafeInteger(contact_id) || contact_id < 1))
    throw new ContactLinkError()
  const name = typeof client === 'string' ? client.trim() : ''
  if (contact_id == null && !name) return { contact_id: null, contact_name: null }
  const rows = await lookup(contact_id ?? null, name, false)
  if (rows.length === 1) return { contact_id: Number(rows[0]!.id), contact_name: rows[0]!.name }
  if (historical && contact_id == null) return { contact_id: null, contact_name: name }
  if (rows.length || contact_id != null) throw new ContactLinkError(rows)
  const pattern = '%' + name.replace(/[!%_]/gu, '!$&') + '%'
  throw new ContactLinkError(await lookup(null, pattern, true))
}
