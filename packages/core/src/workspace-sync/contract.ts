import { z } from 'zod'
import { prepareClientFields } from '../clients/clients.js'

export const workspaceKind = z.enum(['calendar', 'note', 'canvas'])
export type WorkspaceKind = z.infer<typeof workspaceKind>

const calendar = z.object({
  title: z.string().min(1).max(600), date: z.iso.date(),
  time: z.string().regex(/^\d{2}:\d{2}$/u).nullable(),
  end_time: z.string().regex(/^\d{2}:\d{2}$/u).nullable(),
  type: z.string().min(1).max(100), contact_name: z.string().max(400).nullable(),
  description: z.string().nullable(), project_sync_id: z.uuid().nullable().optional(),
})
const note = z.object({
  title: z.string().max(600).nullable(), content_md: z.string(),
  color: z.string().max(300).nullable(), captured_at: z.iso.datetime(),
})
const reference = z.object({ kind: z.enum(['project', 'event', 'note']), id: z.uuid() })
const anchors = z.object({
  srcSide: z.enum(['left', 'right', 'top', 'bottom']),
  dstSide: z.enum(['left', 'right', 'top', 'bottom']),
})
const canvas = z.object({
  title: z.string().min(1).max(600),
  project: z.uuid().nullable(),
  view: z.object({ x: z.number(), y: z.number(), scale: z.number().positive() }).nullable(),
  cards: z.array(z.object({
    key: z.string().regex(/^[a-f0-9]{32}$/u),
    title: z.string().max(600).nullable(), content: z.string(), color: z.string().max(300).nullable(),
    reference: reference.nullable(),
    x: z.number(), y: z.number(), w: z.number().nullable(), h: z.number().nullable(),
    z: z.number().int().min(-2147483648).max(2147483647), collapsed: z.boolean(),
  })).max(2000),
  edges: z.array(z.object({
    from: z.string(), to: z.string(), key: z.string().max(32),
    type: z.string().min(1).max(20), note: z.string().nullable(), anchors: anchors.nullable(),
  })).max(4000),
}).superRefine((value, context) => {
  const cards = new Set(value.cards.map(card => card.key))
  const edges = new Set(value.edges.map(edge => JSON.stringify([edge.from, edge.to, edge.type, edge.key])))
  if (cards.size !== value.cards.length || edges.size !== value.edges.length ||
      value.edges.some(edge => edge.from >= edge.to || !cards.has(edge.from) || !cards.has(edge.to)))
    context.addIssue({ code: 'custom', message: '画布卡片或连线标识无效' })
})
export type CanvasSyncData = z.infer<typeof canvas>
export const workspaceData = { calendar, note, canvas }
export type WorkspaceData = z.infer<typeof calendar> | z.infer<typeof note> | CanvasSyncData

const identity = z.object({ kind: workspaceKind, sync_id: z.uuid(), operated_at: z.iso.datetime() })
const revision = identity.omit({ kind: true }).extend({ version: z.number().int().positive() })
export const workspaceChange = z.discriminatedUnion('kind', [
  revision.extend({ kind: z.literal('calendar'), data: calendar.nullable() }),
  revision.extend({ kind: z.literal('note'), data: note.nullable() }),
  revision.extend({ kind: z.literal('canvas'), data: canvas.nullable() }),
])
const mutationBase = identity.extend({
  mutation_id: z.uuid(), base_version: z.number().int().nonnegative().max(2147483646),
  data: z.unknown(),
})
const contact = z.strictObject({
  name: z.string(), email: z.string().nullable(), phone: z.string().nullable(),
  address: z.string().nullable(), notes: z.string(),
}).refine(fields => {
  try { prepareClientFields(fields, true); return !Object.values(fields).some(value => value?.includes('\0')) }
  catch { return false }
})
export const contactChange = revision.extend({ kind: z.literal('contact'), data: contact.nullable() })
export const contactMutation = mutationBase.extend({ kind: z.literal('contact'), data: contact.nullable() }).strict()
export type ContactMutation = z.infer<typeof contactMutation>
export const workspaceMutation = mutationBase.superRefine((value, context) => {
  if (value.data !== null && !workspaceData[value.kind].strict().safeParse(value.data).success)
    context.addIssue({ code: 'custom', path: ['data'], message: '同步字段无效' })
})
export type WorkspaceChange = z.infer<typeof workspaceChange>
export type WorkspaceMutation = Omit<z.infer<typeof workspaceMutation>, 'data'> & { data: WorkspaceData | null }

/** 将依赖本地对象 ID 的引用保留为标签，防止在另一端打开同号的无关对象。 */
export function portableNote(markdown: string) {
  return markdown.replace(/\[\[[a-z_]+:[^|\]\r\n]+\|([^\]]*)\]\]/gu, '$1')
}
