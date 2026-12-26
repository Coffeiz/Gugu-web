// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { encodeFileReferenceId } from '@gugu/core/file-reference'
import { createApp, effectScope, h, nextTick, reactive, shallowRef } from 'vue'
import { createPinia } from 'pinia'
import { i18n } from '@/i18n'
import { mindAccessKey } from '@/services/mindAccess'
import { skillAccessKey } from '@/services/resourceAccess'
import { webMindAccess } from '@web/mind/access'
import { projectAccessKey } from '@/api/projects'
import { pathFileAccessKey } from '@/services/pathFileAccess'
import { webProjectAccess } from '@web/projects/access'
import GuguChatComposer from '@/components/common/gugu-chat/composer/GuguChatComposer.vue'
import { pathFilesApi } from '@/services/api'
import { createWebChatModelCatalog } from '@web/chat/modelCatalog'
import { chatCitationSiteKey, chatModelCatalogKey, chatToolDetailsKey, type ChatModelCatalog } from '@/components/common/gugu-chat/messages/chatPresentationAccess'
import GuguChatMessageRow from '@/components/common/gugu-chat/messages/GuguChatMessageRow.vue'
import GuguChatCitations from '@/components/common/gugu-chat/messages/GuguChatCitations.vue'
import { applyChatCardSnapshots, stripChatCardSnapshotMarkers } from '@/components/common/gugu-chat/messages/cards/chatCardSnapshots'
import { decorateChatSources, readChatSources } from '@/components/common/gugu-chat/sessions/chatSources'
import { mapSessionMessageDelta } from '@/components/common/gugu-chat/sessions/sessionMessageSync'
import { findClickedChatReference, type ChatMessage, type ChatReference } from '@/components/common/gugu-chat/chatTypes'
import { useChatSources } from '@/components/common/gugu-chat/sessions/useChatSources'
import { renderChatMd } from '@/components/common/gugu-chat/messages/markdown'
import { sanitizeChatHtml } from '@/utils/markdown'
import { projectDeadlinePresentation } from '@/composables/shared/useProjectCardBasics'
import { runtime } from '@/interaction/runtime'
import { provideRuntime } from '@/interaction/runtime/vue'

it('把独占一行的本机文件路径转成可打开的聊天链接', () => {
  const host = document.createElement('div')
  host.innerHTML = sanitizeChatHtml(renderChatMd([
    '渲染输出', String.raw`D:\workspace\镜头\舞台.blend`, '/Users/demo/Render Output/场景.png',
    '普通文字 /Users/demo/ignore.png', '`/Users/demo/inline.png`', '', '```', '/Users/demo/block.png', '```',
  ].join('\n')))
  const links = Array.from(host.querySelectorAll('a'))
  expect(links.map(link => link.textContent)).toEqual(['舞台.blend', '场景.png'])
  expect(decodeURIComponent(links[0]!.getAttribute('href')!.split('/').at(-1)!))
    .toBe('file:///D:/workspace/%E9%95%9C%E5%A4%B4/%E8%88%9E%E5%8F%B0.blend')
})

function mountComposer(catalog: ChatModelCatalog, references: ChatReference[] = [],
  overrides: Partial<InstanceType<typeof GuguChatComposer>['$props']> = {}, skillList?: () => Promise<unknown>) {
  const onReferenceClick = vi.fn()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const noop = () => {}
  const props = {
    textOnly: true, modelValue: references.length ? '查看 @本机文件.txt 和 @合成项目' : '',
    references, pendingAtt: [], attUploading: false, recording: false, voiceInputAvailable: false,
    recordSecs: 0, expanded: false, ownerZ: 0, streaming: false, vw: 800,
    automaticModeEnabled: false, automaticModeAvailable: false, automaticModeSaving: false,
    onToggleAutomaticMode: noop, onRemoveAtt: noop, onOpenFile: noop, onStartRecord: noop, onCancelRecord: noop,
    onStopRecord: noop, onFilePicked: noop, onPaste: noop, onReferenceClick, onSend: noop, onStopStreaming: noop,
  }
  const composer = shallowRef<InstanceType<typeof GuguChatComposer>>()
  const app = createApp({
    setup() {
      provideRuntime(runtime)
      return () => h(GuguChatComposer, { ...props, ...overrides, ref: composer })
    },
  }).use(createPinia()).use(i18n)
  app.provide(mindAccessKey, webMindAccess)
  app.provide(projectAccessKey, webProjectAccess)
  app.provide(chatModelCatalogKey, catalog)
  if (skillList) app.provide(skillAccessKey, { api: { list: skillList } as never, configureWithChat: true })
  app.mount(host)
  return { app, host, composer, onReferenceClick }
}

it('聊天技能菜单使用当前宿主技能列表并只显示已启用技能', async () => {
  const list = vi.fn(async () => ({ skills: [{ id: 'demo', name: '文件技能', enabled: true }, { id: 'off', name: '停用技能', enabled: false }] }))
  const { app, host } = mountComposer(createWebChatModelCatalog(() => 42), [], { textOnly: false }, list)
  try {
    host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('chat.addAttachment')}"]`)?.click()
    await vi.waitFor(() => expect(list).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(document.body.textContent).toContain('文件技能'))
    expect(document.body.textContent).not.toContain('停用技能')
  } finally { app.unmount(); host.remove() }
})

it('后台运行时发送区可以中断，同时保留草稿的发送入口', () => {
  const onInterruptDetachedRun = vi.fn()
  const onSend = vi.fn()
  const { app, host } = mountComposer(createWebChatModelCatalog(() => null), [], {
    modelValue: '待发送草稿', canStopRun: true, onStopStreaming: onInterruptDetachedRun, onSend,
  })
  try {
    const stop = host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('chatUi.interruptRun')}"]`)
    stop?.click()
    expect(onInterruptDetachedRun).toHaveBeenCalledOnce()
    host.querySelector<HTMLButtonElement>('.send-btn:not([aria-label])')?.click()
    expect(onSend).toHaveBeenCalledOnce()
  } finally {
    app.unmount()
    host.remove()
  }
})

it('已有会话在切换模型前提示历史图片可能随下一条消息发送，空白会话不提示', async () => {
  const state = reactive({ sessionId: null as number | null })
  const select = vi.fn()
  const { app, host } = mountComposer({
    selectionKey: 'test:images',
    list: async () => ({ defaultId: 'a', items: [{ id: 'a', model: 'A' }, { id: 'b', model: 'B' }] }),
    read: async () => null,
    select,
  }, [], state)
  const hint = i18n.global.t('chatComposer.historyImagesHint')
  try {
    for (const sessionId of [null, 42]) {
      state.sessionId = sessionId
      await nextTick()
      const button = () => host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('chatComposer.model')}"]`)
      await vi.waitFor(() => expect(button()?.disabled).toBe(false))
      button()!.click()
      await vi.waitFor(() => expect(document.querySelectorAll('.chat-composer-option')).toHaveLength(2))
      expect(document.body.textContent?.includes(hint)).toBe(sessionId !== null)
      button()!.click()
      await vi.waitFor(() => expect(document.querySelectorAll('.chat-composer-option')).toHaveLength(0))
    }
    expect(select).not.toHaveBeenCalled()
  } finally {
    app.unmount()
    host.remove()
  }
})

it('切换会话恢复各自模型，未选择的会话使用全局默认', async () => {
  const state = reactive({ sessionId: 10 })
  let resolveSessionModel!: (id: string) => void
  const sessionModel = new Promise<string>(resolve => { resolveSessionModel = resolve })
  const stored = new Map<number, string>([[20, '9']])
  const selectModel = vi.fn(async (id: number, modelId: string | null) => { stored.set(id, modelId ?? 'platform') })
  const catalog: ChatModelCatalog = {
    selectionKey: 'test:account',
    list: async () => ({ defaultId: '7', items: ['7', '8', '9'].map(id => ({ id, model: `模型 ${id}` })) }),
    read: async id => id === 20 ? sessionModel : stored.get(id) ?? null,
    select: selectModel,
  }
  const { app, host } = mountComposer(catalog, [], state)

  function trigger(root: HTMLElement) {
    return root.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('chatComposer.model')}"]`)
  }
  async function select(label: string) {
    trigger(host)?.click()
    await nextTick()
    const option = [...document.querySelectorAll<HTMLButtonElement>('.chat-composer-option')]
      .find(button => button.textContent?.trim() === label)
    expect(option).toBeDefined()
    option?.click()
    await vi.waitFor(() => expect(trigger(host)?.textContent?.trim()).toBe(label))
  }

  try {
    await vi.waitFor(() => expect(trigger(host)?.textContent?.trim()).toBe('模型 7'))
    await select('模型 8')
    expect(selectModel).toHaveBeenLastCalledWith(10, '8')
    const previousTrigger = trigger(host)
    state.sessionId = 20
    await nextTick()
    expect(trigger(host)).toBe(previousTrigger)
    expect(trigger(host)?.textContent?.trim()).toBe('模型 8')
    expect(trigger(host)?.disabled).toBe(true)
    resolveSessionModel('9')
    await vi.waitFor(() => expect(trigger(host)?.textContent?.trim()).toBe('模型 9'))
    state.sessionId = 30
    await vi.waitFor(() => expect(trigger(host)?.textContent?.trim()).toBe('模型 7'))
    state.sessionId = 10
    await vi.waitFor(() => expect(trigger(host)?.textContent?.trim()).toBe('模型 8'))
    expect(selectModel).toHaveBeenCalledTimes(1)
  } finally {
    app.unmount()
    host.remove()
  }
})

it('点击输入框内的文件和项目引用会打开对应对象，点击普通文字不会', async () => {
  const references: ChatReference[] = [
    { type: 'file', id: 'drop-example', label: '本机文件.txt' },
    { type: 'project', id: 21, label: '合成项目' },
  ]
  const { app, host, onReferenceClick } = mountComposer({
    selectionKey: 'test:chat-model', read: async () => null, select: async () => {}, list: async () => ({ items: [] }),
  }, references)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('.mind-ref-label')).toHaveLength(references.length))
    host.querySelector('.chat-prosemirror p')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onReferenceClick).not.toHaveBeenCalled()
    for (const label of host.querySelectorAll<HTMLElement>('.mind-ref-label')) label.click()
    expect(onReferenceClick.mock.calls).toEqual(references.map(reference => [reference]))
  } finally {
    app.unmount()
    host.remove()
  }
})

it('含 Markdown 和 HTML 字符的引用仍可点击，并保留原始文件名和引用 ID', () => {
  const references: ChatReference[] = [
    { type: 'file', id: 'drop-example', label: '进度 & *复盘* [v2] <草稿>.txt' },
    { type: 'project', id: 21, label: '进度' },
  ]
  const message = document.createElement('div')
  message.innerHTML = sanitizeChatHtml(renderChatMd(
    `查看 @${references[0]!.label} 和 @进度，保留 **加粗**。`, references,
  ))
  const chips = [...message.querySelectorAll('.chat-reference')]
  expect(chips.map(chip => chip.textContent)).toEqual(references.map(reference => reference.label))
  expect(chips.map(chip => findClickedChatReference(chip.querySelector('.mind-ref-label'), references))).toEqual(references)
  expect(message.querySelector('strong')?.textContent).toBe('加粗')
})

it('代码和链接中的同名字面量保留普通文字', () => {
  const references: ChatReference[] = [{ type: 'file', id: 'drop-example', label: 'A & B.txt' }]
  const message = document.createElement('div')
  message.innerHTML = sanitizeChatHtml(renderChatMd(
    '`@A & B.txt` [@A & B.txt](https://example.test "查看 @A & B.txt") 和 @A & B.txt', references,
  ))
  expect(message.querySelector('code')?.textContent).toBe('@A & B.txt')
  expect(message.querySelector('a')?.textContent).toBe('@A & B.txt')
  expect(message.querySelector('a')?.title).toBe('查看 @A & B.txt')
  expect(message.querySelectorAll('.chat-reference')).toHaveLength(1)
})

it.each(['', '查看 @合成项目'])('正文为 %j 时保留未写进正文的引用卡片', text => {
  const references: ChatReference[] = [
    { type: 'project', id: 21, label: '合成项目' },
    { type: 'file', id: 'drop-example', label: '原件 & 资料.txt' },
  ]
  const message = document.createElement('div')
  message.innerHTML = sanitizeChatHtml(renderChatMd(text, [...references, references[1]!]))
  const chips = [...message.querySelectorAll('.chat-reference')]
  expect(chips.map(chip => findClickedChatReference(chip, references))).toEqual(references)
})

it('联网引用仅合并紧邻的匹配链接，普通链接和应用内引用原样保留', () => {
  const sources = readChatSources({ organic: [
    { link: 'https://a.example.test/a', site_name: '示例甲', title: '甲标题', snippet: '甲摘要' },
    { url: 'https://b.example.test/b', title: '乙标题', content: '乙摘要' },
    { url: 'https://a.example.test/other', title: '另一篇' },
  ] })
  const markdown = '参考 [甲](https://a.example.test/a) [乙](https://b.example.test/b)，另见 [普通](https://a.example.test/unmatched) 和 [项目](gugu://open-object/project/1)。\n\n[另一篇](https://a.example.test/other)'
  const decorated = decorateChatSources(renderChatMd(markdown), sources)
  const host = document.createElement('div')
  host.innerHTML = sanitizeChatHtml(decorated.html)
  expect([...host.querySelectorAll('a')].map(anchor => anchor.textContent)).toEqual(['甲 +1', '普通', expect.stringContaining('项目'), '另一篇'])
  expect(decorated.groups.map(group => group.map(item => item.title))).toEqual([['甲标题', '乙标题'], ['另一篇']])
  expect(decorated.groups.map(group => group.map(item => item.summary))).toEqual([['甲摘要', '乙摘要'], ['']])
})

it('主要来源独占一段时，下一段逐行排列的链接都显示为胶囊', () => {
  const html = renderChatMd('**主要来源：**\n\n[匹配文章](https://example.test/known)  \n[额外来源](https://example.test/additional)\n\n正文 [普通链接](https://example.test/other)')
  const { html: decorated } = decorateChatSources(html, readChatSources([{ url: 'https://example.test/known', title: '匹配文章' }]))
  const host = document.createElement('div')
  host.innerHTML = decorated
  expect([...host.querySelectorAll('.chat-source-pill')].map(link => link.textContent)).toEqual(['匹配文章', '额外来源'])
  expect(host.querySelector('a:not(.chat-source-pill)')?.textContent).toBe('普通链接')
})

it.each(['**来源：**', '## 主要来源'])('没有搜索元数据时识别来源标题 %s，保留普通列表链接', heading => {
  const html = renderChatMd([
    heading, '', '- [报告一](https://example.test/one)', '- [报告二](https://example.test/two)',
    '', '其他阅读：', '', '- [普通链接](https://example.test/other)',
  ].join('\n'))
  const result = decorateChatSources(html, [])
  const host = document.createElement('div')
  host.innerHTML = result.html
  expect([...host.querySelectorAll('.chat-source-pill')].map(link => link.textContent)).toEqual(['报告一', '报告二'])
  expect(host.querySelector('a:not(.chat-source-pill)')?.textContent).toBe('普通链接')
})

it('带说明的数据来源标题将分类列表中的链接统一显示为胶囊', () => {
  const html = renderChatMd([
    '- 正文 [普通链接](https://example.test/body)', '',
    '以下是数据来源与不确定性说明：', '',
    '- 行情与历史价格：[行情页](https://example.test/price)、[历史价格](https://example.test/history)',
    '- 评级：[机构甲](https://example.test/rating-a)、[机构乙](https://example.test/rating-b)', '',
    '其他阅读：', '', '- [延伸阅读](https://example.test/related)',
  ].join('\n'))
  const { html: decorated } = decorateChatSources(html, [{
    url: 'https://example.test/history', site: '历史站点', title: '历史价格', summary: '', date: '',
  }])
  const host = document.createElement('div')
  host.innerHTML = decorated
  expect([...host.querySelectorAll('.chat-source-pill')].map(anchor => anchor.textContent))
    .toEqual(['行情页', '历史价格', '机构甲', '机构乙'])
  expect([...host.querySelectorAll('a:not(.chat-source-pill)')].map(anchor => anchor.textContent))
    .toEqual(['普通链接', '延伸阅读'])
})

it('来源段的未匹配网页链接使用简版胶囊，保留正文链接和凭据地址原样', () => {
  const html = renderChatMd([
    '正文 [普通链接](https://example.test/body)。',
    '',
    '**来源**： [已匹配](https://example.test/matched) · [补充报道](https://example.test/report?q=1) · [带用户名](https://app@example.test/user) · [带密码](https://user:pass@example.test/password)',
  ].join('\n'))
  const sources = readChatSources([{ url: 'https://example.test/matched', title: '搜索标题', snippet: '搜索摘要' }])
  const decorated = decorateChatSources(html, sources)
  const host = document.createElement('div')
  host.innerHTML = decorated.html
  expect([...host.querySelectorAll('.chat-source-pill')].map(link => link.textContent)).toEqual(['已匹配', '补充报道', '带用户名', '带密码'])
  expect([...host.querySelectorAll('a:not(.chat-source-pill)')].map(link => link.textContent))
    .toEqual(['普通链接'])
  expect(decorated.groups.map(([source]) => [source?.title, source?.site, source?.summary]))
    .toEqual([['搜索标题', 'example.test', '搜索摘要'], ['补充报道', 'example.test', ''], ['带用户名', 'example.test', ''], ['带密码', 'example.test', '']])
})

it('没有搜索结果时，来源段在回复收尾后也会显示简版胶囊', async () => {
  const text = '来源：[示例报道](https://example.test/article)'
  const presenting = shallowRef(true)
  const host = document.createElement('div')
  const app = createApp({ render: () => h(GuguChatCitations, {
    html: renderChatMd(text), text, presenting: presenting.value,
  }) }).use(i18n).use(createPinia())
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    app.mount(host)
    expect(host.querySelector('.chat-source-pill')).toBeNull()
    presenting.value = false
    await nextTick()
    expect(host.querySelector('.chat-source-pill')?.textContent).toBe('示例报道')
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})

it('来源站点优先使用发布者名称，缺失时显示域名并标记待查询', () => {
  const sources = readChatSources({ results: [
    { url: 'https://news.163.com/article', title: '文章一' },
    { url: 'https://www.example.org/entry', publisher: { name: '示例媒体' }, title: '文章二' },
    { url: 'https://www.example.net/entry', title: '文章三' },
    { url: 'https://163.com.example.org/entry', title: '文章四' },
    { url: 'https://news.qq.com/entry', title: '文章五' },
    { url: 'https://ysxw.cctv.cn/entry', title: '文章六' },
    { url: 'https://paper.ce.cn/entry', title: '文章七' },
    { url: 'https://wallstreetcn.com/entry', title: '文章八' },
  ] })
  expect(sources.map(source => source.site)).toEqual([
    'news.163.com', '示例媒体', 'example.net', '163.com.example.org', 'news.qq.com', 'ysxw.cctv.cn', 'paper.ce.cn', 'wallstreetcn.com',
  ])
  expect(sources.map(source => source.needsSiteName === true)).toEqual([true, false, true, true, true, true, true, true])
})

it('来源胶囊保留 Markdown 名称，仅裸地址随站点查询更新', async () => {
  const links = ['https://example.org/a?tracking=synthetic', 'https://example.org/b']
  const sources = readChatSources(links.map(url => ({ url, title: '文章标题' })))
  let finish!: (value: { name: string }) => void
  const read = vi.fn(() => new Promise<{ name: string }>(resolve => { finish = resolve }))
  const text = `[示例媒体报道](${links[0]})，[${links[1]}](${links[1]})`
  const host = document.createElement('div')
  const app = createApp({ render: () => h(GuguChatCitations, {
    html: renderChatMd(text), text, sources, presenting: false,
  }) }).use(i18n).provide(chatCitationSiteKey, read)
  app.mount(host)
  const labels = () => [...host.querySelectorAll('.chat-source-pill')].map(link => link.textContent)
  try {
    expect(labels()).toEqual(['示例媒体报道', 'example.org'])
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith('https://example.org/a'))
    finish({ name: '示例站点' })
    await vi.waitFor(() => expect(labels()).toEqual(['示例媒体报道', '示例站点']))
  } finally { app.unmount() }
})

it('历史卡片在对象不可用时恢复同一消息的只读快照', () => {
  const href = 'gugu://open-object/event/6'
  const scope = 'synthetic-account-and-message'
  const html = renderChatMd(href)
  const host = document.createElement('div')
  host.innerHTML = html
  const card = host.querySelector('a')!
  card.dataset.chatCardLoaded = ''
  card.querySelector('strong')!.textContent = '已保存的日程'
  expect(stripChatCardSnapshotMarkers(host.innerHTML)).not.toContain('data-chat-card-loaded')
  applyChatCardSnapshots(host.innerHTML, scope, '历史快照')

  host.innerHTML = applyChatCardSnapshots(html, scope, '历史快照')
  expect(host.textContent).toContain('已保存的日程')
  expect(host.textContent).toContain('历史快照')
  expect(host.querySelector('a')?.hasAttribute('href')).toBe(false)
  expect(applyChatCardSnapshots(html, 'another-account', '历史快照')).not.toContain('已保存的日程')
})

it('联网来源忽略带凭据和非网页协议的地址', () => {
  const results = ['https://user:pass@example.test/', 'javascript:alert(1)', 'gugu://open-object/project/1', 'https://example.test/']
    .map(url => ({ url, title: '示例标题' }))
  expect(readChatSources({ results }).map(source => source.url)).toEqual(['https://example.test/'])
})

it('历史文件夹卡片只还原一层文件名字符引用，标题与无障碍名称保持纯文本', () => {
  const href = 'gugu://open-object/folder/personal/sandbox-output-v2'
  const host = document.createElement('div')
  host.innerHTML = renderChatMd('[sandbox&#45;output&#45;v2](' + href + ')\n\n[资料&#32;&#128193;&#60;b&#62;&#34;&#38;#45;](gugu://open-object/folder/personal/docs)')
  const cards = [...host.querySelectorAll('a.chat-object-card')]
  expect(cards.map(card => card.querySelector('.chat-object-card-title')?.textContent))
    .toEqual(['sandbox-output-v2', '资料 📁<b>"&#45;'])
  expect(cards[0]?.getAttribute('href')).toBe(href)
  expect(cards[1]?.getAttribute('aria-label')).toBe('资料 📁<b>"&#45;')
  expect(host.querySelector('b')).toBeNull()
})

it('文件夹链接按内联胶囊和独立文件夹卡片渲染', () => {
  const href = 'gugu://open-object/folder/personal/reference'
  const host = document.createElement('div')
  host.innerHTML = renderChatMd('打开 [参考目录](' + href + ') 查看。\n\n[参考目录](' + href + ')')
  const links = host.querySelectorAll('a')
  expect(links).toHaveLength(2)
  expect(links[0]?.querySelector('.chat-object-link-icon')).not.toBeNull()
  expect(links[1]?.matches('.chat-object-card[data-object-type="folder"]')).toBe(true)
  expect([...links].every(link => link.getAttribute('href') === href)).toBe(true)
})

it('独立对象链接使用统一卡片，连续两张同组，句内和表格保留链接', () => {
  const markdown = [
    '打开 [项目甲](gugu://open-object/project/2) 查看进度。',
    '[项目甲](gugu://open-object/project/2 "当前在执行阶段")',
    '[笔记乙](gugu://open-object/note/4 "这是笔记摘录")',
    '',
    '| 对象 |',
    '| --- |',
    '| [画布丙](gugu://open-object/canvas/7) |',
  ].join('\n')
  const host = document.createElement('div')
  host.innerHTML = sanitizeChatHtml(renderChatMd(markdown))
  const links = [...host.querySelectorAll('a')]
  expect(links.map(link => link.getAttribute('href'))).toEqual([
    'gugu://open-object/project/2', 'gugu://open-object/project/2',
    'gugu://open-object/note/4', 'gugu://open-object/canvas/7',
  ])
  const group = host.querySelector('.chat-object-cards')!
  expect([...group.querySelectorAll('a')]).toEqual([links[1], links[2]])
  expect(links[1]?.textContent).toContain('当前在执行阶段')
  expect(links[2]?.textContent).toContain('这是笔记摘录')
})

it('独立文件卡显示路径中的文件名和扩展名', () => {
  const reference = encodeFileReferenceId({ directoryId: 'personal', relativePath: 'docs/example.pdf' })
  const host = document.createElement('div')
  host.innerHTML = sanitizeChatHtml(renderChatMd(`[打开](gugu://open-object/file/${reference})`))
  const link = host.querySelector('a.chat-object-card')
  expect(link?.getAttribute('aria-label')).toBe('example.pdf')
  expect(link?.querySelector('.chat-object-file-icon svg path')).not.toBeNull()
  expect(link?.querySelector('.chat-object-card-heading')).toBeNull()
  expect(link?.textContent?.trim()).toBe('example.pdf')
})

it('文件夹卡片展示两个子目录和 Markdown 文件，目录名含图片后缀也不请求缩略图', async () => {
  const id = encodeFileReferenceId({ directoryId: 'personal', relativePath: 'reference' })
  const thumbnailUrl = vi.fn(() => '/thumbnail')
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: { id: 1, role: 'ai', time: '', text: '[参考目录](gugu://open-object/folder/' + id + ')' },
    sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  }).use(i18n).provide(pathFileAccessKey, {
    ...pathFilesApi, thumbnailUrl,
    reference: async () => ({ type: 'folder' as const, id, label: 'reference' }),
    entries: async () => ['人物', '场景.png', 'README.md'].map(name => ({
      name, relativePath: 'reference/' + name, size: 0, mimeType: null,
      kind: name === 'README.md' ? 'file' as const : 'directory' as const,
    })),
  })
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('.chat-folder-card-tile svg')).toHaveLength(3))
    const icons = [...host.querySelectorAll('.chat-folder-card-tile svg')].map(icon => icon.innerHTML)
    expect(host.querySelector<HTMLElement>('.chat-folder-card-tile')?.style.color).toBe('')
    expect(icons[0]).toBe(icons[1])
    expect(icons[1]).not.toBe(icons[2])
    expect(thumbnailUrl).not.toHaveBeenCalled()
  } finally {
    app.unmount()
  }
})

it('文件卡按引用读取文件总大小，显示所在文件夹', async () => {
  const file = { directoryId: 'personal' as const, relativePath: 'docs/example.clip' }
  const reference = encodeFileReferenceId(file)
  const contentUrl = vi.fn(() => '/synthetic-file')
  const fetchFile = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, {
    status: 206, headers: { 'Content-Range': 'bytes 0-0/2097152' },
  }))
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: { id: 1, role: 'ai', time: '', text: `gugu://open-object/file/${reference}` },
    sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  }).use(i18n).provide(pathFileAccessKey, { ...pathFilesApi, contentUrl })
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.textContent).toContain('2.0 MB'))
    expect(host.textContent).toContain('docs')
    expect(contentUrl).toHaveBeenCalledExactlyOnceWith(file)
    expect(fetchFile).toHaveBeenCalledExactlyOnceWith('/synthetic-file', expect.objectContaining({ headers: { Range: 'bytes=0-0' } }))
  } finally {
    app.unmount()
    fetchFile.mockRestore()
  }
})

it('桌面对话中的系统图片引用显示文件名、大小和缩略图', async () => {
  const href = 'gugu://open-object/file/drop-synthetic'
  const systemReferenceUrl = (_reference: string, thumbnail?: boolean) =>
    thumbnail ? '/synthetic-file/thumbnail' : '/synthetic-file/metadata'
  const fetchFile = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
    name: '系统图片.png', size: 1024,
  }))
  const host = document.createElement('div')
  const app = createApp(GuguChatMessageRow, {
    msg: { id: 1, role: 'ai', time: '', text: href },
    sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer',
    copiedId: null, voicePlayingId: null, voiceBars: [],
  }).use(i18n).provide(pathFileAccessKey, { ...pathFilesApi, systemReferenceUrl })
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.textContent).toContain('系统图片.png'))
    expect(host.textContent).toContain('1 KB')
    const card = host.querySelector('a.chat-object-card')
    expect(card?.getAttribute('href')).toBe(href)
    expect(card?.querySelector('img')?.getAttribute('src')).toBe('/synthetic-file/thumbnail')
  } finally {
    app.unmount()
    fetchFile.mockRestore()
  }
})

it('流式回复预读已完整的文件引用，最多同时查询五张卡片', async () => {
  const links = Array.from({ length: 7 }, (_, i) => `gugu://open-object/file/drop-synthetic-${i}`)
  const text = shallowRef(links.join('\n\n'))
  const replies: Array<() => void> = []
  const fetchFile = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => {
    replies.push(() => resolve(Response.json({ name: '合成文件.txt', size: 1 })))
  }))
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatCitations, { html: renderChatMd(text.value), text: text.value, presenting: true }),
  }).use(i18n).provide(pathFileAccessKey, {
    ...pathFilesApi, systemReferenceUrl: (id: string) => `/synthetic-file/${id}`,
  })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    app.mount(host)
    await vi.waitFor(() => expect(fetchFile).toHaveBeenCalledTimes(5))
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual(links.slice(0, 5).map(link => `/synthetic-file/${link.split('/').at(-1)}`))
    replies[0]!()
    await vi.waitFor(() => expect(fetchFile).toHaveBeenCalledTimes(6))
    replies.slice(1).forEach(reply => reply())
    await nextTick()
    expect(fetchFile).toHaveBeenCalledTimes(6)
    text.value += '\n\n后续正文'
    await vi.waitFor(() => expect(fetchFile).toHaveBeenCalledTimes(7))
    expect(fetchFile.mock.calls[6]?.[0]).toBe('/synthetic-file/drop-synthetic-6')
  } finally {
    app.unmount()
    replies.forEach(reply => reply())
    fetchFile.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('历史内置技能显示独立卡片，用户技能仍可打开', () => {
  const host = document.createElement('div')
  host.innerHTML = renderChatMd('gugu://open-skill/S9\n\ngugu://open-skill/U9')
  const [builtin, user] = host.querySelectorAll('[data-object-type="skill"]')
  expect(builtin?.textContent).toContain('项目管理')
  expect(builtin?.textContent).toContain('管理阶段与待办')
  expect(builtin?.textContent).not.toContain('S9')
  expect(builtin?.hasAttribute('href')).toBe(false)
  expect(user?.getAttribute('href')).toBe('gugu://open-skill/U9')
})

it('文件技能链接保持目录标识并显示为可打开卡片', () => {
  const host = document.createElement('div')
  host.innerHTML = renderChatMd('gugu://open-skill/skill-demo-123\n\ngugu://open-skill/s9')
  const cards = [...host.querySelectorAll('[data-object-type="skill"]')]
  expect(cards.map(card => card.getAttribute('href'))).toEqual(['gugu://open-skill/skill-demo-123', 'gugu://open-skill/s9'])
})

it('聊天历史里的独立裸地址显示卡片，行内和代码内容保持原文', () => {
  const file = encodeFileReferenceId({ directoryId: 'personal', relativePath: 'docs/example.pdf' })
  const project = 'gugu://open-object/project/2'
  const markdown = [
    '下面每个链接单独一行：', '', `gugu://open-object/file/${file}`, '',
    project, 'gugu://open-object/note/22', '',
    `行内 ${project} 保留原文`, '', '```text', project, '```',
  ].join('\n')
  const host = document.createElement('div')
  host.innerHTML = sanitizeChatHtml(renderChatMd(markdown))
  const cards = [...host.querySelectorAll('a.chat-object-card')]
  expect(cards.map(card => card.getAttribute('aria-label'))).toEqual([
    'example.pdf', `${i18n.global.t('chatUi.objectCardTypes.project')} #2`, `${i18n.global.t('chatUi.objectCardTypes.note')} #22`,
  ])
  expect([...host.querySelectorAll('.chat-object-cards.is-multiple > a')]).toEqual(cards)
  expect(host.querySelector('pre')?.textContent).toContain(project)
  expect([...host.querySelectorAll('p')].some(paragraph => paragraph.textContent === `行内 ${project} 保留原文`)).toBe(true)
})

it('项目引用和看板共用逾期、今天截止和相对日期口径', () => {
  const today = new Date(2026, 10, 21, 12)
  expect(projectDeadlinePresentation({ deadline: '2026-11-19', status: 'active' }, today))
    .toEqual({ label: '逾期 2 天', urgent: true, overdue: true })
  expect(projectDeadlinePresentation({ deadline: '2026-11-21', status: 'active' }, today).label).toBe('今天截止')
  expect(projectDeadlinePresentation({ deadline: '2026-11-28', status: 'pending' }, today).label).toBe('7天后')
  expect(projectDeadlinePresentation({ deadline: '2026-11-19', status: 'done' }, today))
    .toEqual({ label: '11/19', urgent: false, overdue: false })
})

it('项目卡展示授权查询返回的名称、阶段、截止日和进度，缺失项目仍保留引用', async () => {
  const get = vi.fn<typeof webProjectAccess.get>().mockResolvedValueOnce({
    id: 2, name: '示例项目 <验收>', status: 'active', client: null, startDate: null, deadline: '2026-11-25',
    color: 'linear-gradient(135deg,#7ab8a8,#7ab8c8)', progress: 0, currentStage: 's0', archived: false, version: 1, createdAt: '2026-11-21',
    stages: [{ key: 's0', label: '交付阶段', todos: [
      { id: 'a', text: '已核对', done: true }, { id: 'b', text: '待验收', done: false },
    ] }],
  }).mockRejectedValueOnce(new Error('项目不存在'))
  const host = document.createElement('div')
  const msg = { id: 1, role: 'ai', time: '', text: 'gugu://open-object/project/2\ngugu://open-object/project/7\ngugu://open-object/project/2' }
  const app = createApp(GuguChatMessageRow, {
    msg, sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer', copiedId: null,
    voicePlayingId: null, voiceBars: [],
  }).use(i18n).provide(projectAccessKey, { ...webProjectAccess, get })
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('progress')).toHaveLength(2))
    expect(get.mock.calls).toEqual([[2], [7]])
    expect(host.querySelector('.chat-object-card-title')?.textContent).toBe('示例项目 <验收>')
    expect(host.textContent).toContain('交付阶段')
    expect(host.textContent).toContain(i18n.global.t('calendar.types.deadline'))
    expect(host.querySelector('progress')?.value).toBe(50)
    expect(host.querySelector('a[href="gugu://open-object/project/7"] progress')).toBeNull()
    expect(host.querySelector('.chat-project-status')?.textContent).toBe(i18n.global.t('projects.inProgress'))
    expect(host.querySelector('.chat-project-stage-status')).toBeNull()
    expect(host.querySelector('progress')?.style.getPropertyValue('--chat-project-fill')).toBe('#7ab8a8')
    expect(host.querySelector('details')).toBeNull()
  } finally {
    app.unmount()
  }
})

it('来源图标只向固定服务发送域名，局域网地址不加载', () => {
  const sources = readChatSources({ results: [
    { url: 'https://news.example.org/one?private=1#section', title: '示例甲', site_icon: 'https://static.example.org/logo.png' },
    { url: 'https://127.0.0.1/two', title: '示例乙' },
    { url: 'https://news.local/one', title: '本地示例' },
  ] })
  expect(sources.map(item => item.icon)).toEqual([
    'https://icons.duckduckgo.com/ip3/news.example.org.ico', undefined, undefined,
  ])
})

it('历史回复只读取当前轮搜索详情，来源不会串到其他轮', async () => {
  const reference = { kind: 'timeline' as const, messageId: 10, index: 1 }
  const detail = vi.fn(async () => ({ toolResult: { results: [{ url: 'https://example.test/', title: '示例来源' }] } }))
  const reply: ChatMessage = { id: 3, role: 'ai', runId: 'active', text: '[示例](https://example.test/)', time: '' }
  const tool: ChatMessage = {
    id: 1, role: 'tool', runId: 'active', text: '', time: '', toolName: 'web_search', toolStatus: 'success',
    toolDetailsAvailable: true, _toolDetailsSource: reference,
  }
  const messages = [{ ...tool, id: 2, runId: 'older', _toolDetailsSource: { ...reference, index: 0 } }, tool, reply]
  const app = createApp({}).provide(chatToolDetailsKey, detail)
  const scope = effectScope()
  try {
    const sourcesFor = app.runWithContext(() => scope.run(() => useChatSources(() => 7, () => messages, () => [reply])))!
    await vi.waitFor(() => expect(sourcesFor(reply, 2)?.[0]?.title).toBe('示例来源'))
    expect(detail).toHaveBeenCalledExactlyOnceWith(7, reference)
    expect(sourcesFor({ ...reply, runId: 'unrelated' }, 2)).toBeUndefined()
  } finally {
    scope.stop()
  }
})

it('从历史响应恢复只含引用的消息后，可从消息行打开引用', async () => {
  const reference: ChatReference = { type: 'file', id: 'drop-example', label: '历史原件.txt' }
  const [msg] = mapSessionMessageDelta({
    messages: [{ id: 42, role: 'user', content: '', references: [reference], createdAt: '2026-01-01T00:00:00Z' }],
  }, () => 1, () => ({ role: 'user' }))
  const onReferenceClick = vi.fn()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(GuguChatMessageRow, {
    msg: msg!, sessionId: 17, isGroupSession: false, interactionAnswerMode: 'composer',
    copiedId: null, voicePlayingId: null, voiceBars: [], onReferenceClick,
  }).use(i18n)
  app.mount(host)
  try {
    await nextTick()
    const chip = host.querySelector<HTMLElement>('.chat-reference')
    expect(chip?.textContent).toBe(reference.label)
    chip?.click()
    expect(onReferenceClick).toHaveBeenCalledExactlyOnceWith(reference)
  } finally {
    app.unmount()
    host.remove()
  }
})

it('独立卡片消息隐藏时间戳，普通消息和含卡片的正文保留时间戳', () => {
  const link = 'gugu://open-object/project/2'
  const messages = [
    { role: 'interaction', text: '', interaction: {
      promptId: 1, kind: 'choice', title: '请选择', body: '', options: [],
    } },
    { role: 'ai', text: link },
    { role: 'ai', text: '', linkButtons: { message: '打开项目', buttons: [{ id: 'p', label: '项目', url: link }] } },
    { role: 'ai', text: `这是项目。\n\n${link}` },
    { role: 'user', text: '给我看看项目' },
  ]
  for (const [index, message] of messages.entries()) {
    const host = document.createElement('div')
    const app = createApp(GuguChatMessageRow, {
      msg: { id: index, time: '09:30', ...message }, timestamp: '09:30',
      sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer',
      copiedId: null, voicePlayingId: null, voiceBars: [],
    }).use(i18n)
    app.mount(host)
    try {
      expect(host.querySelector('.msg-time')?.textContent).toBe(index < 3 ? undefined : '09:30')
    } finally {
      app.unmount()
    }
  }
})

it('聊天中的本机文件链接转成应用内动作，浏览器不会直接导航到文件协议', () => {
  const url = 'file:///workspace/example/report.md'
  const content = document.createElement('template')
  content.innerHTML = sanitizeChatHtml(renderChatMd(`已生成 [报告](${url})。`))
  const link = content.content.querySelector('a')
  expect(link?.textContent).toBe('报告')
  expect(link?.getAttribute('href')).toBe('gugu://resolve-library-link/' + encodeURIComponent(url))
  expect(link?.hasAttribute('target')).toBe(false)
})

it('推理滑块按会话和模型独立记忆，默认继承，未提供档位时隐藏', async () => {
  const state = reactive({ sessionId: 51 })
  const stored = new Map<number, string>()
  const { app, host, composer } = mountComposer({
    selectionKey: 'test:reasoning', read: async sid => stored.get(sid) ?? 'a',
    select: async (sid, id) => { stored.set(sid, id ?? 'a') },
    list: async () => ({ items: ['a', 'b', 'c'].map(id => ({
      id, model: id, reasoningEfforts: id === 'c' ? undefined : ['low', 'high'],
    })) }),
  }, [], state)
  const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="' + i18n.global.t('chatComposer.model') + '"]')!
  async function open() {
    await vi.waitFor(() => expect(trigger()?.disabled).toBe(false))
    trigger().click()
    await nextTick()
    return document.querySelector<HTMLInputElement>('input[type=range]')
  }
  async function select(id: string) {
    const item = [...document.querySelectorAll<HTMLButtonElement>('.chat-composer-option')].find(b => b.textContent?.trim() === id)!
    item.click()
    await vi.waitFor(() => expect(trigger()?.textContent?.trim()).toBe(id))
  }
  try {
    const slider = (await open())!
    expect(slider.value).toBe('0')
    const levels = document.querySelectorAll<HTMLButtonElement>('.effort-labels button')
    expect([...levels].map(button => button.textContent?.trim())).toEqual(['effortDefault', 'low', 'high'].map(
      key => i18n.global.t(key === 'effortDefault' ? 'chatComposer.effortDefault' : 'profileByokUi.' + key)))
    levels[1].click()
    await nextTick()
    expect(slider.value).toBe('1')
    expect(levels[1].getAttribute('aria-pressed')).toBe('true')
    const track = slider.previousElementSibling!
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20))
    const scale = slider.parentElement!
    scale.setPointerCapture = vi.fn()
    const pointer = (name: string, x: number) => scale.dispatchEvent(Object.assign(
      new MouseEvent(name, { bubbles: true, clientX: x }), { pointerId: 1 }))
    pointer('pointerdown', 100)
    pointer('pointermove', 149)
    await nextTick()
    expect(levels[1].getAttribute('aria-pressed')).toBe('true')
    pointer('pointermove', 151)
    await nextTick()
    expect(levels[2].getAttribute('aria-pressed')).toBe('true')
    expect(composer.value?.effortFor()).toBe('low')
    pointer('pointerup', 160)
    await nextTick()
    expect(composer.value?.effortFor()).toBe('high')
    pointer('pointerdown', 200)
    pointer('pointerup', 0)
    pointer('lostpointercapture', 0)
    scale.click()
    await nextTick()
    expect(slider.value).toBe('0')
    expect(composer.value?.effortFor()).toBeUndefined()
    pointer('pointerdown', 180)
    await nextTick()
    pointer('pointercancel', 180)
    await nextTick()
    expect(levels[0].getAttribute('aria-pressed')).toBe('true')
    slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await nextTick()
    expect(slider.isConnected).toBe(true)
    slider.value = '2'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    expect(composer.value?.effortFor()).toBe('high')
    await select('b')
    expect((await open())?.value).toBe('0')
    await select('a')
    expect((await open())?.value).toBe('2')
    await select('c')
    expect(await open()).toBeNull()
    await select('a')
    state.sessionId = 52
    await nextTick()
    expect((await open())?.value).toBe('0')
    state.sessionId = 51
    await nextTick()
    expect((await open())?.value).toBe('2')
    localStorage.removeItem('gugu_chat_reasoning')
    window.dispatchEvent(new StorageEvent('storage', { key: 'gugu_chat_reasoning' }))
    await nextTick()
    expect(composer.value?.effortFor()).toBeUndefined()
    expect(document.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('0')
  } finally {
    app.unmount()
    host.remove()
    localStorage.removeItem('gugu_chat_reasoning')
  }
})

it('首次发送前选择的推理强度只转入新建的会话', async () => {
  const state = reactive({ sessionId: null as number | null })
  const { app, host, composer } = mountComposer({
    selectionKey: 'test:draft-effort', read: async () => 'a', select: async () => {},
    list: async () => ({ defaultId: 'a', items: [{ id: 'a', model: 'a', reasoningEfforts: ['low', 'high'] }] }),
  }, [], state)
  try {
    const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="' + i18n.global.t('chatComposer.model') + '"]')
    await vi.waitFor(() => expect(trigger()?.disabled).toBe(false))
    trigger()!.click()
    await nextTick()
    const slider = document.querySelector<HTMLInputElement>('input[type=range]')!
    slider.value = '1'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    expect(composer.value?.effortFor()).toBe('low')
    const save = composer.value!.captureDraft()
    state.sessionId = 61
    await nextTick()
    save(61)
    expect(composer.value?.effortFor(61, 'a')).toBe('low')
    expect(composer.value?.effortFor(62, 'a')).toBeUndefined()
  } finally {
    app.unmount()
    host.remove()
    localStorage.removeItem('gugu_chat_reasoning')
  }
})

it('紧凑模式只显示模型名，悬停与分组保留同名模型来源并按原 ID 切换', async () => {
  let selected: string | null = 'first'
  const select = vi.fn(async (_sid: number, id: string | null) => { selected = id })
  const { app, host } = mountComposer({
    selectionKey: 'test:providers', read: async () => selected, select,
    list: async () => ({ items: [
      { id: 'first', model: 'deepseek-flash', provider: 'deepseek' },
      { id: 'second', model: 'DeepSeek-Flash', provider: 'openai' },
      { id: 'third', model: 'MiniMax-M4', provider: 'minimax' },
    ] }),
  }, [], { sessionId: 72 })
  try {
    const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="' + i18n.global.t('chatComposer.model') + '"]')!
    const provider = i18n.global.t('adminAgentUi.providerOpenai')
    const label = () => trigger().querySelector<HTMLElement>('[title]')!
    await vi.waitFor(() => expect(trigger()?.textContent?.trim()).toBe('deepseek-flash'))
    expect(label().title).toContain(i18n.global.t('adminAgentUi.providerDeepseek'))
    trigger().click()
    await nextTick()
    const options = [...document.querySelectorAll<HTMLButtonElement>('.chat-composer-option')]
    const groups = [...document.querySelectorAll('.chat-model-group-title')].map(el => el.textContent)
    expect(groups).toContain(i18n.global.t('adminAgentUi.providerDeepseek'))
    expect(groups).toContain(provider)
    expect(options[0]?.textContent?.trim()).toBe('deepseek-flash')
    expect(options[1]?.textContent?.trim()).toBe('DeepSeek-Flash')
    expect(options[2]?.textContent?.trim()).toBe('MiniMax-M4')
    options[1]!.click()
    await vi.waitFor(() => expect(trigger().textContent?.trim()).toBe('DeepSeek-Flash'))
    expect(label().title).toBe('DeepSeek-Flash · ' + provider)
    expect(select).toHaveBeenCalledWith(72, 'second')
  } finally {
    app.unmount()
    host.remove()
  }
})

it('上下键回看本人消息后恢复草稿，组合键直接引导，输入法确认不发送', async () => {
  // jsdom 不提供文本行几何，模拟单行编辑区。
  const createRange = document.createRange.bind(document)
  const ranges = vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [new DOMRect(0, 0, 100, 20)],
  }))
  const onSend = vi.fn()
  const props = reactive({
    modelValue: '草稿', sessionId: 42, streaming: true, onSend,
    messages: ['第一条', '第二条', '回复', '群友'].map((text, id) => ({
      text, id, time: '', role: id < 2 ? 'user' : id === 2 ? 'assistant' : 'member',
    })),
    'onUpdate:modelValue': (value: string) => { props.modelValue = value },
  })
  const { app, host } = mountComposer(createWebChatModelCatalog(() => 42), [], props)
  try {
    await vi.waitFor(() => expect(host.querySelector('.chat-prosemirror')).toBeTruthy())
    const editor = host.querySelector<HTMLElement>('.chat-prosemirror')!
    const press = async (key: string, modifiers: KeyboardEventInit = {}) => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }))
      await nextTick()
    }
    await press('ArrowUp')
    expect(editor.textContent).toBe('第二条')
    await press('ArrowUp')
    expect(editor.textContent).toBe('第一条')
    await press('ArrowDown')
    expect(editor.textContent).toBe('第二条')
    await press('ArrowDown')
    expect(editor.textContent).toBe('草稿')
    await press('ArrowUp')
    // 切换后即使草稿恰好相同，也不能上翻到原会话。
    props.sessionId = 43
    props.messages = []
    await nextTick()
    await press('ArrowUp')
    expect(editor.textContent).toBe('第二条')
    await press('Enter', { isComposing: true })
    expect(onSend).not.toHaveBeenCalled()
    await press('Enter', { altKey: true })
    await press('Enter', { metaKey: true })
    await press('Enter')
    expect(onSend.mock.calls).toEqual([[true], [true], []])
  } finally {
    ranges.mockRestore()
    app.unmount()
    host.remove()
  }
})
