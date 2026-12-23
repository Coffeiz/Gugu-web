import { describe, expect, it, vi } from 'vitest'
import { desktopMindAccess } from '@desktop/mind/access'

vi.mock('@desktop/bridge/bridge', () => ({
  desktopData: { notes: async () => [{ id: 12, title: '项目访谈', contentMd: '需求记录' }], clients: async () => [], projects: async () => [], calendar: async () => [] },
  requestDesktopFile: async () => [],
}))
vi.mock('@desktop/resources/transport', () => ({
  desktopSkillsApi: { list: async () => ({ skills: [
    { id: 'demo', name: '文件整理', description_short: '自动归档' },
    { id: 'other', name: '绘画', description_short: '草图' },
  ] }) },
}))

describe('桌面引用建议', () => {
  it('按正文匹配笔记并返回聊天引用所需的 ID', async () => {
    expect(await desktopMindAccess.refSuggest('需求记录')).toEqual([
      { type: 'canvas_note', sourceKind: 'note', id: 12, label: '项目访谈', subtitle: '笔记' },
    ])
  })

  it('根据名称或描述找到文件技能，返回技能目录编号', async () => {
    expect(await desktopMindAccess.refSuggest('归档')).toEqual([
      { type: 'skill', id: 'demo', label: '文件整理', subtitle: '自动归档' },
    ])
  })
})
