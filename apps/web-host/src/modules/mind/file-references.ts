import { CoreError } from '@gugu/core'
import { decodeFileReferenceId } from '@gugu/core/file-reference'
import { buildPlaceableFileSearchQuery } from '@gugu/core/mind'
import type { Pool } from 'pg'
import { createDiskFileSearchSources } from '../search/files.js'
import { createWorkspaceFileReads } from '../workspaces/files.js'

/** 候选只从当前用户的授权目录生成，引用保存目录、相对路径和当时的文件身份。 */
export function createMindFileReferences(pool: Pool, storageRoot: string, includeFolders = false) {
  const sources = createDiskFileSearchSources(pool, storageRoot)
  const files = createWorkspaceFileReads(pool, storageRoot)
  return async (owner: string, query: string, limit: number, signal?: AbortSignal) => {
    if (!query) return []
    const types = includeFolders ? ['file', 'folder'] as const : ['file'] as const
    const search = { q: query, types, ...buildPlaceableFileSearchQuery(query, limit, null) } as const
    const hits = (await Promise.all(sources.filter(source => includeFolders || source.type === 'file').map(async source =>
      (await source.search(owner, search, signal)).map(hit => ({ hit, type: source.type }))
    ))).flat()
    const references = await Promise.all(hits.map(async ({ hit, type }) => {
      signal?.throwIfAborted()
      const { directoryId, relativePath, location } = hit.path_file
      if (type === 'folder' && 'link' in hit && typeof hit.link === 'string')
        return { type, id: hit.link.slice('gugu://open-object/folder/'.length), label: hit.title, subtitle: hit.subtitle, location }
      const directory = typeof directoryId === 'string' && directoryId !== 'personal'
        ? { projectId: Number(directoryId.slice('project:'.length)) } : directoryId
      try {
        return await files.reference(owner, directory, relativePath, undefined, type === 'folder' ? 'folder' : 'file')
      } catch (error) {
        if (error instanceof CoreError && error.code === 'not_found') return null
        throw error
      }
    }))
    return references.filter(item => item !== null)
  }
}

export function createMindFileReferenceResolver(pool: Pool, storageRoot: string) {
  const files = createWorkspaceFileReads(pool, storageRoot)
  return async (owner: string, id: string) => {
    const decoded = decodeFileReferenceId(id)
    if (!decoded) return null
    const { directoryId, relativePath } = decoded
    const directory = typeof directoryId === 'string' && directoryId.startsWith('project:') ? { projectId: Number(directoryId.slice(8)) }
      : directoryId === 'personal' || typeof directoryId === 'number' ? directoryId : null
    if (directory === null) return null
    try {
      return await files.reference(owner, directory, relativePath)
    } catch (error) {
      if (error instanceof SyntaxError || (error instanceof CoreError && ['not_found', 'forbidden', 'invalid_request'].includes(error.code))) return null
      throw error
    }
  }
}
