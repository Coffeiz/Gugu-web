import { z } from 'zod'

export const workspaceKind = z.enum(['calendar', 'note'])
export type WorkspaceKind = z.infer<typeof workspaceKind>

const calendar = z.object({
  title: z.string().min(1).max(600), date: z.iso.date(),
  time: z.string().regex(/^\d{2}:\d{2}$/u).nullable(),
  end_time: z.string().regex(/^\d{2}:\d{2}$/u).nullable(),
  type: z.string().min(1).max(100), contact_name: z.string().max(400).nullable(),
  description: z.string().nullable(),
})
const note = z.object({
  title: z.string().max(600).nullable(), content_md: z.string(),
  color: z.string().max(300).nullable(), captured_at: z.iso.datetime(),
})
export const workspaceData = { calendar, note }
export type WorkspaceData = z.infer<typeof calendar> | z.infer<typeof note>

const identity = z.object({ kind: workspaceKind, sync_id: z.uuid(), operated_at: z.iso.datetime() })
export const workspaceChange = identity.extend({ version: z.number().int().positive(), data: z.union([calendar, note]).nullable() })
export const workspaceMutation = identity.extend({
  mutation_id: z.uuid(), base_version: z.number().int().nonnegative().max(2147483646),
  data: z.unknown(),
}).superRefine((value, context) => {
  if (value.data !== null && !workspaceData[value.kind].strict().safeParse(value.data).success)
    context.addIssue({ code: 'custom', path: ['data'], message: '同步字段无效' })
})
export type WorkspaceChange = z.infer<typeof workspaceChange>
export type WorkspaceMutation = Omit<z.infer<typeof workspaceMutation>, 'data'> & { data: WorkspaceData | null }

/** 将依赖本地对象 ID 的引用保留为标签，防止在另一端打开同号的无关对象。 */
export function portableNote(markdown: string) {
  return markdown.replace(/\[\[[a-z_]+:(?:\d+|(?:path|drop)-[A-Za-z0-9_-]+)\|([^\]]*)\]\]/gu, '$1')
}
