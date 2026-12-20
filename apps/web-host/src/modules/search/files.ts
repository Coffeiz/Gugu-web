import { encodeFileReferenceId } from '@gugu/core/file-reference'
import { walkSearchTree, searchBatches, type SearchProgress, type SearchFilesystemEntry } from '@gugu/search'
import { CoreError } from '@gugu/core'
import { createWorkspaceFileReads } from '../workspaces/files.js'
import type { ResolvedObjectPath } from '@gugu/core/agent'
import { FILE_KEYWORD_SEARCH_BUDGET_MS, type GlobalSearchQuery, type GlobalSearchSource } from '@gugu/search'
import { createLocalFileTree, UnsafeLocalPathError } from '@gugu/fs/node'
import type { Pool } from 'pg'
import { normalizeOwnerId } from '../../shared/owner-context.js'
import { projectFilePath } from '../files/paths.js'
import { personalFileRootPath, sandboxTarget, workspaceDirectoryPath } from '../workspaces/roots.js'

interface SearchRoot {
  directoryId: number | 'personal' | `project:${number}`
  name: string
  storageKey: string
}

interface PathHit {
  id: string
  title: string
  subtitle: string
  link?: string
  path_file: { directoryId: SearchRoot['directoryId']; relativePath: string; directoryName: string; location: ResolvedObjectPath }
}

type Hit = { kind: 'file' | 'folder'; id: string; title: string; subtitle: string; path_file?: PathHit['path_file'] }

export function createDiskFileSearchSources(pool: Pick<Pool, 'query'>, storageRoot: string) {
  // Core 为每次搜索建立单独的查询快照，文件和文件夹可以共用一次目录遍历。
  const files = createWorkspaceFileReads(pool, storageRoot)
  type ScanResult = Record<'file' | 'folder', PathHit[]> & { partial: boolean; truncated: boolean }
  const searches = new WeakMap<GlobalSearchQuery, Map<string, Promise<ScanResult>>>()

  async function roots(owner: string): Promise<SearchRoot[]> {
    const [projects, workspaces] = await Promise.all([
      pool.query<{ id: number; name: string; start_date: unknown; created_at: unknown }>(
        'SELECT id,name,start_date,created_at FROM projects WHERE user_id=$1 AND deleted_at IS NULL ORDER BY id', [owner]),
      pool.query<{ id: number; name: string; directory_name: string }>(
        'SELECT id,name,directory_name FROM workspace_directories WHERE user_id=$1 AND deleted_at IS NULL ORDER BY id', [owner]),
    ])
    return [
      { directoryId: 'personal', name: '个人文件', storageKey: personalFileRootPath(owner) },
      ...projects.rows.map((row): SearchRoot => ({
        directoryId: `project:${row.id}`, name: row.name,
        storageKey: projectFilePath(owner, row.id, row.name, row.start_date, row.created_at),
      })),
      ...workspaces.rows.map((row): SearchRoot => ({
        directoryId: row.id, name: row.name, storageKey: workspaceDirectoryPath(owner, row.directory_name),
      })),
    ]
  }

  async function scan(owner: string, query: GlobalSearchQuery, signal?: AbortSignal, progress?: SearchProgress<Hit>) {
    type Ranked = { item: PathHit; hits: number; rank: number }
    const found: Record<'file' | 'folder', Ranked[]> = { file: [], folder: [] }
    const terms = query.queries.map(term => term.startsWith('/') ? term : term.normalize('NFC').toLowerCase())
    const compare = (left: Ranked, right: Ranked) =>
      right.hits - left.hits || left.rank - right.rank || left.item.title.localeCompare(right.item.title)
    const browse = terms.length === 0
    const requested = query.types ?? ['file', 'folder']
    const deadline = performance.now() + FILE_KEYWORD_SEARCH_BUDGET_MS
    let remaining = 10_000
    let partial = false
    let truncated = false
    const expired = () => {
      signal?.throwIfAborted()
      if (!progress && !browse && performance.now() >= deadline) partial = true
      return partial
    }
    const complete = () => (['file', 'folder'] as const)
      .every(type => !requested.includes(type) || found[type].length >= query.perType)
    const searchRoots = await roots(owner)
    async function add(kind: 'file' | 'folder', candidate: Ranked) {
      if (progress) {
        const { title, subtitle, path_file } = candidate.item
        const { directoryId, relativePath, location } = path_file
        await progress.add(location.value, progress.references
          ? { kind, title, subtitle, id: encodeFileReferenceId({ directoryId, relativePath }) }
          : { kind, ...candidate.item })
        return
      }
      const candidates = found[kind]
      if (kind === 'folder') {
        const previous = candidates.findIndex(entry => entry.item.path_file.location.value === candidate.item.path_file.location.value)
        if (previous >= 0) {
          if (compare(candidate, candidates[previous]!) >= 0) return
          candidates.splice(previous, 1)
        }
      }
      candidates.push(candidate)
      candidates.sort(compare)
      if (candidates.length > query.perType) { candidates.pop(); truncated = true }
    }

    if (requested.includes('folder') && !browse) {
      const { rows: links } = await pool.query<{ project_id: number; directory_id: number }>(`
        SELECT DISTINCT l.project_id,l.directory_id FROM project_workspace_directories l
        JOIN workspaces w ON w.directory_id=l.directory_id AND w.user_id=l.user_id AND w.kind='directory' AND w.enabled
        WHERE l.user_id=$1`, [owner])
      const directories = new Map(searchRoots.map(root => [root.directoryId, root]))
      for (const project of searchRoots) {
        if (expired()) break
        if (typeof project.directoryId !== 'string' || project.directoryId === 'personal') continue
        const projectId = Number(project.directoryId.slice(8))
        const linked = links.filter(link => link.project_id === projectId)
        const targets = linked.length ? linked.map(link => directories.get(link.directory_id)) : [project]
        const title = project.name.normalize('NFC').toLowerCase()
        for (const target of targets) {
          if (expired()) break
          if (!target) continue
          const sandboxPath = sandboxTarget(target.storageKey)
          const hits = terms.filter(term => term.startsWith('/') ? sandboxPath === term : title.includes(term)).length
          if (query.mode === 'AND' ? hits !== terms.length : hits === 0) continue
          const directory = typeof target.directoryId === 'number' ? target.directoryId : { projectId }
          try {
            const reference = await files.reference(owner, directory, '', undefined, 'folder')
            if (reference.location.value !== sandboxPath) continue
            await add('folder', { item: {
              id: JSON.stringify([target.directoryId, '']), title: project.name, subtitle: target.name,
              link: 'gugu://open-object/folder/' + reference.id,
              path_file: { directoryId: target.directoryId, directoryName: target.name, relativePath: '', location: reference.location },
            }, hits, rank: title === terms[0] ? 0 : 1 })
          } catch (error) {
            if (!(error instanceof CoreError && error.code === 'not_found')) throw error
          }
        }
      }
    }
    rootsLoop: for (const root of searchRoots) {
      const tree = createLocalFileTree(storageRoot, root.storageKey)
      const sandboxRoot = sandboxTarget(root.storageKey)
      async function match(entry: SearchFilesystemEntry, directory: string) {
        const kind = entry.kind === 'file' ? 'file' : 'folder'
        if (query.types && !query.types.includes(kind)) return
        const title = entry.name.normalize('NFC').toLowerCase()
        const path = entry.relativePath.normalize('NFC').toLowerCase()
        const sandboxPath = `${sandboxRoot}/${entry.relativePath}`
        const hits = terms.filter(term => term.startsWith('/') ? sandboxPath === term : path.includes(term)).length
        if (!browse && (query.mode === 'AND' ? hits !== terms.length : hits === 0)) return
        const rank = browse ? 3 : title === terms[0] ? 0 : title.startsWith(terms[0]!) ? 1 : title.includes(terms[0]!) ? 2 : 3
        const candidate = {
          item: {
            id: JSON.stringify([root.directoryId, entry.relativePath]),
            title: entry.name, subtitle: [root.name, directory].filter(Boolean).join(' · '),
            path_file: { directoryId: root.directoryId, directoryName: root.name, relativePath: entry.relativePath, location: { kind: 'sandbox' as const, value: sandboxPath } },
          },
          hits, rank,
        }
        await add(kind, candidate)
      }
      if (progress) {
        await walkSearchTree(signal!, tree.searchEntries, entry => {
          progress.visit()
          if (entry.relativePath.length > 4096) { progress.skip(); return Promise.resolve() }
          return match(entry, entry.relativePath.split('/').slice(0, -1).join('/'))
        }, error => {
          if (!(error instanceof UnsafeLocalPathError) && !['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException)?.code ?? '')) throw error
          progress.skip()
        })
        continue
      }
      const directories = ['']
      while (directories.length) {
        if (expired()) break rootsLoop
        const directory = directories.pop()!
        let entries
        try { entries = await tree.list(directory) }
        catch (error) {
          if (!(error instanceof UnsafeLocalPathError)) throw error
          continue
        }
        for (const entry of entries ?? []) {
          if (expired()) break rootsLoop
          if (browse && remaining-- <= 0) { partial = true; break rootsLoop }
          if (entry.kind !== 'file') directories.push(entry.relativePath)
          await match(entry, directory)
          if (browse && complete()) { truncated = true; break rootsLoop }
        }
      }
    }
    return { file: found.file.map(result => result.item), folder: found.folder.map(result => result.item), partial, truncated }
  }

  const sources = (['file', 'folder'] as const).map(type => ({
    type, label: type === 'file' ? '文件' : '文件夹',
    async searchCoverage(query: GlobalSearchQuery, rawOwner: string) {
      const result = await searches.get(query)?.get(normalizeOwnerId(rawOwner))
      return { partial: result?.partial === true, truncated: result?.truncated === true }
    },
    async search(rawOwner: string, query: GlobalSearchQuery, signal?: AbortSignal) {
      const owner = normalizeOwnerId(rawOwner)
      let byOwner = searches.get(query)
      if (!byOwner) { byOwner = new Map(); searches.set(query, byOwner) }
      const pending = byOwner.get(owner) ?? scan(owner, query, signal)
      byOwner.set(owner, pending)
      const items = (await pending)[type]
      if (type === 'file') return items.map(item => ({ ...item }))
      return Promise.all(items.map(async item => {
        signal?.throwIfAborted()
        if (item.link) return { ...item }
        const { directoryId, relativePath } = item.path_file
        const directory = typeof directoryId === 'string' && directoryId !== 'personal'
          ? { projectId: Number(directoryId.slice(8)) } : directoryId
        try {
          const reference = await files.reference(owner, directory, relativePath, undefined, 'folder')
          return { ...item, link: 'gugu://open-object/folder/' + reference.id }
        } catch (error) {
          if (error instanceof CoreError && error.code === 'not_found') return { ...item }
          throw error
        }
      }))
    },
  } satisfies GlobalSearchSource))
  return Object.assign(sources, {
    stream(owner: string, query: GlobalSearchQuery, references: boolean, signal: AbortSignal) {
      return searchBatches<Hit>(signal, references, async (progress, abort) => {
        if (!query.queries.length) return
        await scan(normalizeOwnerId(owner), { ...query, types: ['file', 'folder'] }, abort, progress)
      })
    },
  })
}
