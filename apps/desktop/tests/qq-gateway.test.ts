import { qqPrivateReply } from '../../../packages/gateway/tests/fixtures/qq-private-reply.js'
import type { createDesktopImDispatch } from '../src/main/modules/im/gateway/delivery/dispatch.js'
import { qqPrivateMessage } from '../../../packages/gateway/tests/fixtures/qq-private-message.js'
import { expect, it, vi } from 'vitest'
import type { QqConnectionPorts } from '@gugu/gateway/qq'
import { createDesktopQqGateway } from '../src/main/modules/im/gateway/platforms/qq/index.js'

it('QQ 绑定消息只用于认证，随后只登记绑定用户的私聊', async () => {
  const bot = { appId: 'app', appSecret: 'synthetic-secret', userId: null as string | null, privateStreamingEnabled: false, groupChatEnabled: false, groupMessageFormat: 'compat' as 'compat' | 'markdown', groupReplyMode: 'reply_mentions' as 'reply_mentions' | 'reply_all' | 'record_only', privateMessageFormat: 'markdown' as 'compat' | 'markdown', enabled: true, revision: '1', bindingEventId: null as string | null }
  const admit = vi.fn(async (..._args: Parameters<Parameters<typeof createDesktopQqGateway>[1]>) => {})
  const consumeBinding = vi.fn(async (source: { userId: string; eventId: string }, text: string) => {
    if (text !== '123456') return false
    bot.userId = source.userId
    bot.bindingEventId = source.eventId
    return true
  })
  const connected = Promise.withResolvers<QqConnectionPorts>()
  const dispatch = Promise.withResolvers<Parameters<ReturnType<typeof createDesktopImDispatch>>[0]>()
  let groupDelivery: Parameters<ReturnType<typeof createDesktopImDispatch>>[0] | undefined
  const outbound: unknown[] = []
  const gateway = createDesktopQqGateway({ read: async () => bot, consumeBinding }, admit,
    async options => { if (options.group) groupDelivery = options; else dispatch.resolve(options) },
    () => ({ async request(input) {
      const path = new URL(input.url).pathname
      const auth = path.endsWith('/getAppAccessToken')
      if (!auth) outbound.push({ path, body: JSON.parse(Buffer.from(input.body as Uint8Array).toString()) })
      const result = auth ? { access_token: 'synthetic-access', expires_in: 7200 } : { id: 'synthetic-message' }
      return { status: 200, headers: {}, body: (async function* () { yield Buffer.from(JSON.stringify(result)) })(), cancel() {} }
    } }),
    options => {
      connected.resolve(options)
      const closed = Promise.withResolvers<void>()
      return { closed: closed.promise, async stop() { closed.resolve() } }
    }, undefined, undefined, {
      host: { async request<T>(method: string) { return (method === 'im.qq.sequence' ? 1 : null) as T } },
      encryption: {
        async isAsyncEncryptionAvailable() { return true },
        async encryptStringAsync() { return Buffer.from([1]) },
        async decryptStringAsync() { return { result: '', shouldReEncrypt: false } },
      },
    })
  try {
    await gateway.start()
    const { onEvent, onReadyChange } = await connected.promise
    await gateway.settled()
    expect(gateway.health().running).toBe(0)
    onReadyChange?.(true)
    expect(gateway.health().running).toBe(1)
    onReadyChange?.(false)
    expect(gateway.health().running).toBe(0)
    const signal = new AbortController().signal
    const message = (user: string, content: string) => ({ id: content === '123456' ? 'binding' : 'msg', author: { user_openid: user }, content })
    await onEvent('GROUP_MESSAGE_CREATE', message(qqPrivateMessage.author.user_openid, '123456'), signal)
    expect(consumeBinding).not.toHaveBeenCalled()
    await onEvent('C2C_MESSAGE_CREATE', message(qqPrivateMessage.author.user_openid, '123456'), signal)
    await onEvent('C2C_MESSAGE_CREATE', message(qqPrivateMessage.author.user_openid, '123456'), signal)
    expect(admit).not.toHaveBeenCalled()
    await onEvent('C2C_MESSAGE_CREATE', message('other', '测试'), signal)
    await onEvent('C2C_MESSAGE_CREATE', qqPrivateMessage, signal)
    const delivery = await dispatch.promise
    const reply = { version: 1, kind: 'reply.requested', ...qqPrivateReply,
      scope: { ...delivery.connection, chatType: 'c2c', chatId: null, platformUserId: qqPrivateReply.recipient } } as const
    expect(await delivery.send(reply)).toBe('accepted')
    expect(outbound).toEqual([{
      path: `/v2/users/${qqPrivateReply.recipient}/messages`,
      body: expect.objectContaining({ msg_id: 'binding', msg_type: 0, content: expect.stringContaining('身份已绑定') }),
    }, { path: `/v2/users/${qqPrivateReply.recipient}/messages`, body: expect.objectContaining({
      msg_id: qqPrivateReply.originalMessageId, msg_type: 2, markdown: { content: qqPrivateReply.text },
    }) }])
    bot.privateMessageFormat = 'compat'
    expect(await delivery.send(reply)).toBe('accepted')
    expect(outbound.at(-1)).toMatchObject({ body: { msg_type: 0, content: qqPrivateReply.text } })
    bot.enabled = false
    expect(await delivery.send(reply)).toBe('rejected')
    expect(outbound).toHaveLength(3)
    await onEvent('C2C_MESSAGE_CREATE', qqPrivateMessage, signal)
    expect(admit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), expect.stringMatching(/^[a-f0-9]{64}$/), expect.objectContaining({
      eventId: qqPrivateMessage.id, text: qqPrivateMessage.content,
      scope: expect.objectContaining({ platform: 'qq', chatType: 'c2c', platformUserId: qqPrivateMessage.author.user_openid }),
    }), undefined, expect.objectContaining({ authorize: expect.any(Function), files: [] }))
    bot.enabled = true
    await onEvent('C2C_MESSAGE_CREATE', { ...qqPrivateMessage, id: 'broken-media',
      attachments: [{ filename: '示例.png', url: 'http://media.invalid/media.png' }] }, signal)
    expect(outbound.at(-1)).toMatchObject({
      body: { msg_id: 'broken-media', content: expect.stringContaining('暂时无法从 QQ 下载附件') },
    })
    expect(admit).toHaveBeenCalledOnce()
    const groupMessage = { ...qqPrivateMessage, id: 'group-message', group_openid: 'group-test',
      mentions: [{ bot: true, is_you: true, id: 'synthetic-bot' }] }
    await onEvent('GROUP_AT_MESSAGE_CREATE', groupMessage, signal)
    bot.groupChatEnabled = true
    await onEvent('GROUP_MESSAGE_CREATE', { ...groupMessage, id: 'passive-normal', mentions: [] }, signal)
    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...groupMessage, id: 'passive-other-bot', mentions: [{ bot: true, is_you: false }] }, signal)
    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...groupMessage, id: 'passive-unknown-bot', mentions: [{ bot: true }] }, signal)
    expect(admit.mock.calls.slice(1)).toEqual(['passive-normal', 'passive-other-bot', 'passive-unknown-bot'].map(eventId => [
      expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), expect.any(String), expect.objectContaining({ eventId }), undefined, expect.objectContaining({ recordOnly: true }),
    ]))
    expect(groupDelivery).toBeUndefined()
    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...groupMessage, author: { member_openid: 'other' } }, signal)
    expect(admit).toHaveBeenCalledTimes(5)
    await onEvent('GROUP_AT_MESSAGE_CREATE', groupMessage, signal)
    expect(admit).toHaveBeenCalledTimes(6)
    expect(groupDelivery?.group?.id).toBe('group-test')
    expect(admit).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), groupDelivery?.connectionId, expect.objectContaining({
      botMentioned: true, scope: expect.objectContaining({ chatType: 'group', chatId: 'group-test' }),
    }), undefined, expect.objectContaining({ authorize: expect.any(Function) }))
    bot.groupReplyMode = 'reply_all'
    await onEvent('GROUP_MESSAGE_CREATE', { ...groupMessage, id: 'unmentioned', mentions: [] }, signal)
    expect(admit).toHaveBeenCalledTimes(7)
    expect(admit).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), groupDelivery?.connectionId, expect.objectContaining({
      eventId: 'unmentioned', botMentioned: false,
    }), undefined, expect.objectContaining({ authorize: expect.any(Function) }))

    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...groupMessage, id: 'member-message', author: { member_openid: 'other' } }, signal)
    expect(admit).toHaveBeenCalledTimes(8)
    expect(admit).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), groupDelivery?.connectionId, expect.objectContaining({
      scope: expect.objectContaining({ chatId: 'group-test', platformUserId: 'other' }),
    }), undefined, expect.objectContaining({ authorize: expect.any(Function) }))
    const member = admit.mock.lastCall?.[2]
    if (!member || !groupDelivery?.group) throw new Error('群成员消息未准入')
    expect(await groupDelivery.group.authorizeMessage(member)).toBe(true)
    bot.groupMessageFormat = 'markdown'
    expect(await groupDelivery.send({ ...reply, scope: member.scope, recipient: 'group-test', originalMessageId: 'member-message' })).toBe('accepted')
    expect(outbound.at(-1)).toMatchObject({ path: '/v2/groups/group-test/messages',
      body: { msg_type: 2, markdown: { content: qqPrivateReply.text } } })

    bot.groupReplyMode = 'record_only'
    expect(await groupDelivery.group.authorizeMessage(member)).toBe(false)
    const outboundCount = outbound.length
    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...groupMessage, id: 'record-only-media',
      attachments: [{ filename: '示例.png', url: 'http://media.invalid/media.png' }] }, signal)
    expect(outbound).toHaveLength(outboundCount)
    bot.groupReplyMode = 'reply_mentions'
    const callsBeforeAtOnly = admit.mock.calls.length
    const { mentions: _mentions, ...atOnly } = groupMessage
    await onEvent('GROUP_AT_MESSAGE_CREATE', { ...atOnly, id: 'at-event-only', content: '' }, signal)
    expect(admit).toHaveBeenCalledTimes(callsBeforeAtOnly + 1)
    expect(admit).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), groupDelivery.connectionId, expect.objectContaining({
      eventId: 'at-event-only', text: '@咕咕', qqAtEventOnly: true, botMentioned: false,
    }), undefined, expect.objectContaining({ authorize: expect.any(Function) }))
    expect(await groupDelivery.group.authorizeMessage(admit.mock.lastCall![2])).toBe(true)

  } finally { await gateway.stop() }
})

it('桌面 QQ 引用与表情配对按连接隔离，并在重开后保留', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createDesktopQqReferences } = await import('../src/main/modules/im/gateway/platforms/qq/references.js')
  const directory = await mkdtemp(join(tmpdir(), 'gugu-qq-reference-'))
  const signal = new AbortController().signal
  const scope = { platform: 'qq', ownerId: 'desktop', botId: 'bot', chatType: 'c2c', chatId: null, platformUserId: 'user' } as const
  const other = { ...scope, platformUserId: 'other' }
  const encryption = {
    async isAsyncEncryptionAvailable() { return true },
    async encryptStringAsync(value: string) { return Buffer.from(value) },
    async decryptStringAsync(value: Buffer) { return { result: value.toString(), shouldReEncrypt: false } },
  }
  let now = 1_000
  const open = () => createDesktopQqReferences(directory, encryption, () => now)
  try {
    const refs = [{ face_type: '6', face_id: '1' }]
    const first = open()
    await first.remember(scope, 'index', { content: '测试引用', sender_id: 'user' }, signal)
    await first.rememberAttachments(scope, 'index', { 2: 'a'.repeat(32) }, signal)
    await first.queueFace(scope, 'face', refs, signal)
    expect(await first.takeFace(other, 'picture', signal)).toEqual([])
    const group = { ...scope, chatType: 'group', chatId: 'g1' } as const
    const peer = { ...group, platformUserId: 'member-b' }
    await first.remember(group, 'original', { sender_id: 'user', sender_name: '小北', content: '群消息' }, signal)
    await first.rememberAttachments(group, 'original', { 0: 'b'.repeat(32) }, signal)
    const second = open()
    expect(await second.read(peer, 'original', signal)).toMatchObject({ sender_name: '小北', content: '群消息', attachments: [{}] })
    expect(await second.read({ ...peer, chatId: 'g2' }, 'original', signal)).toBeNull()
    await second.rememberAttachments(peer, 'original', { 0: 'c'.repeat(32) }, signal)
    expect(await second.attachment(peer, 'original', 0, signal)).toBe('b'.repeat(32))
    for (const isolated of [{ ...peer, chatId: 'g2' }, { ...peer, botId: 'another' }, { ...peer, ownerId: 'another' }, scope]) {
      expect(await second.attachment(isolated, 'original', 0, signal)).toBeNull()
    }
    expect(await second.attachment(group, 'original', 0, signal)).toBe('b'.repeat(32))
    expect(await second.read(scope, 'index', signal)).toMatchObject({ content: '测试引用' })
    expect(await second.read(other, 'index', signal)).toBeNull()
    await second.remember(scope, 'index', { content: '测试引用', sender_id: 'user' }, signal)
    expect(await second.attachment(scope, 'index', 2, signal)).toBe('a'.repeat(32))
    expect(await second.attachment(other, 'index', 2, signal)).toBeNull()
    expect(await second.attachment(scope, 'index', 1, signal)).toBeNull()
    expect(await second.takeFace(scope, 'picture', signal)).toEqual(refs)
    expect(await open().takeFace(scope, 'picture', signal)).toEqual(refs)
    expect(await second.takeFace(scope, 'next-picture', signal)).toEqual([])
    now += 7 * 24 * 60 * 60 * 1_000
    expect(await second.read(scope, 'index', signal)).toBeNull()
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it.each([
  { revoke: false, owner: false }, { revoke: false, owner: true }, { revoke: true, owner: true },
])('桌面 QQ 恢复原群收件时复核绑定（解密撤权 $revoke，发言者为 owner $owner）', async ({ revoke, owner }) => {
  const { createHash } = await import('node:crypto')
  const { desktopImEventKey } = await import('../src/main/modules/im/gateway/inbound/inbox.js')
  const bot = { appId: 'bot', appSecret: 'synthetic', enabled: true, revision: '1', userId: 'owner',
    bindingEventId: null, privateMessageFormat: 'markdown' as const, privateStreamingEnabled: true, groupChatEnabled: true, groupHistorySearchEnabled: true, groupWebToolsEnabled: false, groupProviderSearchEnabled: false, groupReplyMode: 'reply_mentions' as 'reply_mentions' | 'record_only' }
  const event = { version: 1, kind: 'message.received', eventId: 'message', text: '测试群收件', quotedText: null, botMentioned: true,
    scope: { platform: 'qq', ownerId: 'desktop', botId: 'bot', chatType: 'group', chatId: 'group', platformUserId: owner ? 'owner' : 'member' } } as const
  const connectionId = createHash('sha256').update(JSON.stringify(['qq-group', 'bot', 'group', 'owner'])).digest('hex')
  const connected = Promise.withResolvers<QqConnectionPorts>()
  const decoded = Promise.withResolvers<void>()
  const dispatch = vi.fn(async (_options: Parameters<ReturnType<typeof createDesktopImDispatch>>[0]) => {})
  const admit = vi.fn(async (..._args: Parameters<Parameters<typeof createDesktopQqGateway>[1]>) => {})
  const gateway = createDesktopQqGateway({ read: async () => ({ ...bot }), consumeBinding: async () => false }, admit, dispatch,
    () => ({ async request() { throw new Error('未预期的网络请求') } }),
    options => {
      connected.resolve(options)
      const closed = Promise.withResolvers<void>()
      return { closed: closed.promise, async stop() { closed.resolve() } }
    }, undefined, undefined, {
      host: { async request<T>(_method: string, params?: Record<string, unknown>) {
        return (params?.after ? null : { connectionId, eventKey: desktopImEventKey(event), sealedEvent: 'AQ==' }) as T
      } },
      encryption: {
        async isAsyncEncryptionAvailable() { return true },
        async encryptStringAsync() { return Buffer.from([1]) },
        async decryptStringAsync() {
          if (revoke) bot.groupChatEnabled = false
          decoded.resolve()
          return { result: JSON.stringify({ event }), shouldReEncrypt: false }
        },
      },
    })
  try {
    await gateway.start()
    const { onReadyChange, onEvent } = await connected.promise
    onReadyChange?.(true)
    await decoded.promise
    await new Promise<void>(resolve => setImmediate(resolve))
    const groups = dispatch.mock.calls.map(([options]) => options).filter(options => options.group)
    expect(groups.map(options => options.connectionId)).toEqual(revoke ? [] : [connectionId])
    if (!revoke) {
      const receipt = { connectionId, eventKey: desktopImEventKey(event), sealedEvent: 'AQ==', name: 'group_context_search' }
      const signal = new AbortController().signal
      expect(await gateway.authorizeGroupTool(receipt, signal)).toBe(true)
      for (const name of ['shell', 'generate_image'])
        expect(await gateway.authorizeGroupTool({ ...receipt, name }, signal)).toBe(owner)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'http_get' }, signal)).toBe(owner)
      bot.groupWebToolsEnabled = true
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'http_get' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'similar_image_search' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'view_media' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'send_item' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'send_file' }, signal)).toBe(owner)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'web_search' }, signal)).toBe(owner)
      bot.groupWebToolsEnabled = false
      bot.groupProviderSearchEnabled = true
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'view_media' }, signal)).toBe(owner)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'send_item' }, signal)).toBe(owner)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'web_search' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'http_get' }, signal)).toBe(true)
      expect(await gateway.authorizeGroupTool({ ...receipt, name: 'list_projects' }, signal)).toBe(owner)

      expect(await gateway.authorizeGroupTool({ ...receipt, connectionId: 'wrong' }, signal)).toBe(false)
      bot.groupHistorySearchEnabled = false
      expect(await gateway.authorizeGroupTool(receipt, signal)).toBe(owner)
      bot.groupReplyMode = 'record_only'
      await onEvent('GROUP_AT_MESSAGE_CREATE', {
        id: 'record', group_openid: 'other-group', author: { member_openid: 'owner' }, content: '测试仅记录',
      }, new AbortController().signal)
      expect(admit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ platform: 'qq', ownerId: 'desktop' }), expect.any(String), expect.objectContaining({ text: '测试仅记录' }), undefined,
        expect.objectContaining({ recordOnly: true, files: [] }))
      expect(dispatch.mock.calls.filter(([options]) => options.group)).toHaveLength(1)
    }
  } finally { await gateway.stop() }
})

it.each([
  { group: true, title: '群成员只带引用索引时恢复另一成员的图片' },
  { group: false, title: '私聊重新暂存原语音，区分来源缺失和实际超限' },
])('桌面 QQ 引用附件：$title', async ({ group }) => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createDesktopQqReferences } = await import('../src/main/modules/im/gateway/platforms/qq/references.js')
  const { writeDesktopAgentAttachment } = await import('../src/main/modules/agent/attachments.js')
  const directory = await mkdtemp(join(tmpdir(), 'gugu-qq-voice-'))
  const encryption = {
    async isAsyncEncryptionAvailable() { return true },
    async encryptStringAsync(value: string) { return Buffer.from(value) },
    async decryptStringAsync(value: Buffer) { return { result: value.toString(), shouldReEncrypt: false } },
  }
  const boundUser = 'synthetic-member'
  const scope = { platform: 'qq', ownerId: 'desktop', botId: 'app', chatType: 'c2c', chatId: null, platformUserId: boundUser } as const
  const bot = { appId: scope.botId, userId: boundUser, appSecret: 'synthetic-secret', enabled: true, revision: '1',
    bindingEventId: null, privateStreamingEnabled: false, groupChatEnabled: group }
  const references = createDesktopQqReferences(directory, encryption)
  const signal = new AbortController().signal
  const admit = vi.fn(async (..._args: Parameters<Parameters<typeof createDesktopQqGateway>[1]>) => true)
  const report = vi.fn()
  const connected = Promise.withResolvers<QqConnectionPorts>()
  const id = 'a'.repeat(32)
  const bytes = group ? Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex') : Buffer.alloc(77_761)
  let storedSize = bytes.length
  const gateway = createDesktopQqGateway({ read: async () => bot, consumeBinding: async () => false },
    admit, async () => {}, () => ({ request: async () => { throw new Error('引用测试无需网络') } }),
    options => {
      connected.resolve(options)
      const closed = Promise.withResolvers<void>()
      return { closed: closed.promise, async stop() { closed.resolve() } }
    }, undefined, report, {
      host: { async request<T>(method: string) {
        expect(method).toBe('agent.attachments.download')
        return { storageKey: '.chat_attachments/' + id, name: '示例', ext: group ? 'png' : 'amr', mime: group ? 'image/png' : 'audio/amr', size: storedSize } as T
      } },
      encryption, dataDirectory: directory, references,
    })
  try {
    await writeDesktopAgentAttachment(directory, id, bytes)
    const sourceScope = group ? { ...scope, chatType: 'group' as const, chatId: 'group-test', platformUserId: 'member-a' } : scope
    await references.remember(sourceScope, 'original', { sender_id: sourceScope.platformUserId }, signal)
    await references.rememberAttachments(sourceScope, 'original', { 0: id }, signal)
    await gateway.start()
    const { onEvent } = await connected.promise
    if (group) {
      await onEvent('GROUP_AT_MESSAGE_CREATE', {
        id: 'reply', group_openid: 'group-test', author: { member_openid: 'member-b' },
        content: '请说明用法', mentions: [{ bot: true, is_you: true, id: 'synthetic-bot' }],
        message_scene: { ext: ['msg_idx=reply', 'ref_msg_idx=original'] },
      }, signal)
      expect(admit.mock.lastCall?.[4]?.files).toMatchObject([
        { quoted: true, mime: 'image/png', bytes: new Uint8Array(bytes) },
      ])
      return
    }
    const reply = (messageId: string, source: string) => onEvent('C2C_MESSAGE_CREATE', {
      id: messageId, content: '听下', author: { user_openid: boundUser },
      message_scene: { ext: ['msg_ref_idx=' + source] },
      message_reference: { attachments: [{ filename: '示例.amr', content_type: 'audio/amr' }] },
    }, signal)
    await reply('reply', 'original')
    expect(admit.mock.lastCall?.[2].text).toBe('听下')
    expect(admit.mock.lastCall?.[4]?.files).toMatchObject([
      { quoted: true, voice: true, mime: 'audio/amr', bytes: new Uint8Array(bytes) },
    ])
    await reply('missing', 'missing-original')
    expect(admit.mock.lastCall?.[2].text).toBe('听下\n\n［引用附件未能载入，无法读取或保存。请直接发送原附件。］')
    expect(admit.mock.lastCall?.[4]?.files).toEqual([])
    expect(report).toHaveBeenCalledWith('qq_quote_unavailable')
    storedSize = 101 * 1024 * 1024
    await reply('oversize', 'original')
    expect(admit.mock.lastCall?.[2].text).toMatch(/引用附件超出大小限制/u)
    expect(admit.mock.lastCall?.[4]?.files).toEqual([])
    expect(report).toHaveBeenCalledWith('qq_media_size')
  } finally {
    await gateway.stop()
    await rm(directory, { recursive: true, force: true })
  }
})
