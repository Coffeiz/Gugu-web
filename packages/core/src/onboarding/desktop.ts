import type { Kysely } from 'kysely'
import { CoreError } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import { createDesktopAppearanceService } from '../preferences/desktop-appearance.js'
import { createKyselyPreferenceDocumentStore } from '../preferences/document-store.js'
import { desktopExamples, desktopExampleState } from './desktop-examples.js'
import { createOnboardingService } from './service.js'
import { createKyselyOnboardingStore } from './store.js'

export async function desktopOnboarding(db: Kysely<Database>, ownerId: string,
  params: { patch?: unknown; reopen?: unknown }, development: boolean) {
  const patch = params.patch
  const fields = patch && typeof patch === 'object' && !Array.isArray(patch)
    ? patch as Record<string, unknown> : undefined
  const { exampleLocale, exampleAction, ...guide } = fields ?? {}
  const service = createOnboardingService(createKyselyOnboardingStore(db, 'sqlite', {
    enableNewGuide: true,
    async beforeSave(tx, update) {
      if (!update.dismissed && !update.completed_at) return
      const prefs = await createDesktopAppearanceService(createKyselyPreferenceDocumentStore(tx, 'sqlite')).get(ownerId)
      await desktopExamples(tx, ownerId, 'auto', exampleLocale ?? prefs.locale, prefs.timezone)
    },
  }))
  if (exampleAction !== undefined) {
    if (!development || (exampleAction !== 'seed' && exampleAction !== 'clear'))
      throw new CoreError('invalid_request', '示例数据操作仅限桌面开发环境')
    const change = await db.transaction().execute(async tx => {
      const prefs = await createDesktopAppearanceService(createKyselyPreferenceDocumentStore(tx, 'sqlite')).get(ownerId)
      return desktopExamples(tx, ownerId, exampleAction, exampleLocale, prefs.timezone)
    })
    return { ...await service.get(ownerId), seed: change }
  }
  if (params.reopen === true) return service.reopen(ownerId)
  if (patch !== undefined) return service.update(ownerId, fields ? guide : patch)
  const state = await service.get(ownerId)
  return { ...state, seed: { ...state.seed as Record<string, unknown>, ...await desktopExampleState(db) } }
}
