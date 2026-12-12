import { clientSummary, dataContext, readClientRelated, type DataServices } from '@gugu/core'
import type { SqlDataRuntime } from '@gugu/core/data'
import type { ClientCreateInput, ClientResponse } from '../../app.js'

export function createClientOperations(core: SqlDataRuntime, publish?: (ownerId: string) => Promise<unknown>) {
  const withOwner = <T>(ownerId: string, work: (data: DataServices) => Promise<T>) =>
    core.transaction(dataContext(ownerId), work)
  const changed = (ownerId: string) => Promise.resolve().then(() => publish?.(ownerId)).catch(() => {})
  return {
    async list(ownerId: string): Promise<ClientResponse[]> {
      return withOwner(ownerId, async (data) =>
        (await data.clients.list()).map(clientSummary),
      )
    },
    async create(ownerId: string, input: ClientCreateInput): Promise<ClientResponse> {
      const row = await withOwner(ownerId, async data => clientSummary(await data.clients.create({ ...input })))
      await changed(ownerId)
      return row
    },
    async update(ownerId: string, clientId: number, input: ClientCreateInput) {
      const row = await withOwner(ownerId, async data => clientSummary(await data.clients.update(clientId, { ...input })))
      await changed(ownerId)
      return row
    },
    related(ownerId: string, clientId: number) {
      return readClientRelated(core.db, ownerId, clientId, 'postgres')
    },
    async delete(ownerId: string, clientId: number): Promise<void> {
      await withOwner<void>(ownerId, (data) => data.clients.delete(clientId))
      await changed(ownerId)
    },
  }
}
