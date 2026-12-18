import { imLocalReadPermission } from '../../src/agent/scenes/im/owner/tools.js'
import { sceneAllowsTool } from '../../src/agent/scenes/index.js'
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { classifyImGroupInbound, defaultImTools, imActorInputFromPayload, imDisplayPolicy, resolveImAccess, resolveImActor } from '../../src/im/access.js'
import { desktopImGroupToolAllowed, imCanUseGroupOwnerMemory, imCanUseTool, imContextPolicy, imVisibleToolNames } from '../../src/agent/scenes/im/index.js'
import { userBotGroupFileToolsAllowed, userBotGroupToolFlags } from '../../src/im/user-bots.js'
import type { ImActorInput, ImBotAccess, ImPlatform } from '../../src/im/access.js'

const bot: ImBotAccess = { id: '7', ownerId: 'owner-a', platform: 'qq', ownerPlatformUserId: 'sender-owner', groupAllowedTools: ['web_search'], groupOwnerMemoryEnabled: true }
const input: ImActorInput = { ownerId: 'owner-a', botId: '7', platform: 'qq', chatType: 'group', chatId: 'group-a', platformUserId: 'sender-owner', botMentioned: true, mentionsOtherBot: false }
const resolve = (scope: Parameters<typeof resolveImAccess>[0]) => resolveImAccess(scope, bot)

test('IM展示偏好沿默认值，群强制隐藏、飞书私聊强制完整，不改变身份权限',()=>{
  assert.deepEqual(imDisplayPolicy('telegram','c2c',{}),{toolDisplay:'all',showIntermediateReplies:false})
  for(const mode of ['off','slow_only','all'])assert.deepEqual(imDisplayPolicy('telegram','c2c',{im_tool_display_mode:mode,show_intermediate_replies:true}),{toolDisplay:mode,showIntermediateReplies:true})
  assert.deepEqual(imDisplayPolicy('feishu','group',{im_tool_display_mode:'all',show_intermediate_replies:true}),{toolDisplay:'off',showIntermediateReplies:false})
  assert.deepEqual(imDisplayPolicy('feishu','c2c',{im_tool_display_mode:'off'}),{toolDisplay:'all',showIntermediateReplies:true})
  assert.equal(imDisplayPolicy('telegram','c2c',{show_intermediate_replies:[]}).showIntermediateReplies,false)
})

test('批次身份从逐条平台事实解析，不能用汇总owner角色覆盖混合发言权限', () => {
  const binding = { ownerId: input.ownerId, botId: input.botId, platform: input.platform }
  const message = { owner_user_id: input.ownerId, bot_id: input.botId, platform: input.platform,
    platform_user_id: input.platformUserId, chat_type: 'group', chat_id: input.chatId, bot_mentioned: true }
  const member = { ...message, platform_user_id: 'sender-member' }
  const payload = { ...message, _turn_speakers: [{ platform_user_id: input.platformUserId, role: 'owner' }], _batch_messages: [member, message] }
  const actor = resolveImActor(imActorInputFromPayload(binding, payload), resolve)
  assert.equal(actor.role, 'member')
  assert.equal(actor.verifiedOwner, false)
  assert.equal(imContextPolicy(actor, bot, true).loadOwnerContext, false)
  for (const patch of [{ owner_user_id: 'owner-b' }, { bot_id: '8' }, { channel_id: '8' },
    { platform: 'telegram' }, { chat_id: 'group-b' }, { platform_user_id: '' }]) {
    assert.throws(() => imActorInputFromPayload(binding, { ...payload, _batch_messages: [{ ...member, ...patch }, message] }))
  }
  assert.throws(() => imActorInputFromPayload(binding, { ...payload, _batch_messages: [message, member] }))
  assert.throws(() => imActorInputFromPayload(binding, { ...payload, _batch_messages: [] }))
  const privateMessage = { ...message, chat_type: 'c2c', chat_id: null }
  assert.throws(() => imActorInputFromPayload(binding, { ...privateMessage,
    _batch_messages: [{ ...privateMessage, platform_user_id: 'sender-member' }, privateMessage] }))
})

test('群入站分类保留只读/需at/其他Bot语义，不把私聊或微信强行纳入群规则', () => {
  for (const platform of ['feishu', 'qq', 'telegram'] as const) {
    const message = { platform, chatType: 'group' as const, chatId: 'group-a', groupMentioned: false, mentionsOtherBot: false }
    assert.equal(classifyImGroupInbound(message, { readOnly: false, requiresAt: false }), 'reply')
    assert.equal(classifyImGroupInbound(message, { readOnly: true, requiresAt: false }), 'passive')
    assert.equal(classifyImGroupInbound(message, { readOnly: false, requiresAt: true }), 'passive')
    assert.equal(classifyImGroupInbound({ ...message, mentionsOtherBot: true }, { readOnly: false, requiresAt: false }), 'passive')
    assert.equal(classifyImGroupInbound({ ...message, mentionsOtherBot: true, groupMentioned: true }, { readOnly: false, requiresAt: true }), 'reply')
    assert.equal(classifyImGroupInbound({ ...message, chatType: 'c2c', chatId: null }, { readOnly: true, requiresAt: true }), null)
    assert.equal(classifyImGroupInbound({ ...message, platform: 'wechat' }, { readOnly: true, requiresAt: true }), null)
  }
})

test('平台身份与Bot所有者、平台和内部ID共同验证，显示身份不能跨Bot提权', () => {
  assert.equal(resolve(input).role, 'owner')
  for (const scope of [{ ...input, ownerId: 'owner-b' }, { ...input, botId: '8' }, { ...input, platform: 'telegram' as const }]) {
    const access = resolve(scope)
    assert.equal(access.role, 'unknown')
    assert.notEqual(access.allowedToolNames, null)
  }
  assert.deepEqual(resolve({ ...input, platformUserId: 'sender-member' }), { role: 'member', allowedToolNames: ['web_search', 'http_get'] })
  assert.equal(resolveImAccess(input, { ...bot, ownerPlatformUserId: null }).role, 'unknown')
})

test('群权限保留搜图和发送文件，过滤已退役的文件读取权限', () => {
  const scope = { ...input, platformUserId: 'sender-member' }
  assert.deepEqual(resolveImAccess(scope, {
    ...bot, groupAllowedTools: ['similar_image_search', 'read_file', 'send_item'],
  }).allowedToolNames, ['similar_image_search', 'send_item'])
  assert.deepEqual(resolveImAccess(scope, {
    ...bot, groupAllowedTools: ['similar_image_search'],
  }).allowedToolNames, ['similar_image_search'])
})

test('共享群工具规则保留搜索到HTTP读取的权限映射，但不开放附件准入', () => {
  const allTools = ['web_search', 'http_get', 'similar_image_search', 'send_item', 'group_context_search']
  assert.deepEqual(userBotGroupToolFlags(allTools), {
    groupWebToolsEnabled: true, groupProviderSearchEnabled: true, groupHistorySearchEnabled: true,
  })
  for (const tool of allTools) assert.equal(desktopImGroupToolAllowed('qq', false, allTools, tool), true)
  const member = { ...input, platformUserId: 'sender-member' }
  for (const tools of [allTools, ['web_search']]) {
    const allowed = tools === allTools
    const actor = resolveImActor(member, candidate => resolveImAccess(candidate, { ...bot, groupAllowedTools: tools }))
    assert.equal(imCanUseTool(actor, 'view_media'), allowed)
    assert.equal(desktopImGroupToolAllowed('qq', false, tools, 'view_media'), allowed)
  }
  assert.equal(desktopImGroupToolAllowed('qq', false, ['web_search'], 'http_get'), true)
  assert.equal(desktopImGroupToolAllowed('qq', false, ['send_item'], 'http_get'), false)
  assert.equal(desktopImGroupToolAllowed('qq', false, ['send_item'], 'list_projects'), false)
  assert.equal(userBotGroupFileToolsAllowed(['send_item']), true)
  assert.equal(userBotGroupFileToolsAllowed(['web_search']), false)
  assert.equal(userBotGroupFileToolsAllowed(['web_search', 'group_context_search']), false)
  assert.equal(userBotGroupFileToolsAllowed({ groupWebToolsEnabled: false, groupProviderSearchEnabled: true }), false)
  assert.equal(userBotGroupFileToolsAllowed({ groupWebToolsEnabled: true, groupProviderSearchEnabled: false }), true)
})

test('四个平台私聊均须匹配已绑定发言人', () => {
  for (const platform of ['qq', 'telegram', 'feishu', 'wechat'] as const) {
    const ownBot = { ...bot, platform }
    const scope = { ...input, platform, chatType: 'c2c' as const, platformUserId: 'stranger' }
    assert.equal(resolveImAccess(scope, ownBot).role, 'unknown')
    assert.equal(resolveImAccess({ ...scope, platformUserId: 'sender-owner' }, ownBot).role, 'owner')
    assert.equal(resolveImAccess({ ...scope, platformUserId: 'sender-owner' }, { ...ownBot, ownerPlatformUserId: null }).role, 'unknown')
    assert.equal(resolveImAccess({ ...scope, ownerId: 'owner-b' }, ownBot).role, 'unknown')
    assert.equal(resolveImAccess(scope, null).role, 'unknown')
  }
})

test('单一已验证 owner 保留权限，提及判定只影响群回复', () => {
  const owner = resolveImActor(input, resolve)
  assert.equal(owner.role, 'owner')
  assert.equal(owner.ownerMentionAuthorized, true)
  const ordinary = resolveImActor({ ...input, botMentioned: false }, resolve)
  assert.equal(ordinary.role, 'owner')
  assert.equal(ordinary.verifiedOwner, true)
  assert.equal(imContextPolicy(ordinary, bot, true).loadOwnerContext, false)
  assert.equal(imContextPolicy(ordinary, bot, true).groupOwnerMemoryEnabled, true)
  assert.equal(resolveImActor({ ...input, botMentioned: false, speakers: [{ platformUserId: input.platformUserId }] }, resolve).role, 'owner')
  assert.equal(resolveImActor({ ...input, mentionsOtherBot: true }, resolve).role, 'owner')
  assert.equal(resolveImActor({ ...input, batchMessages: [] }, resolve).role, 'owner')
})

test('混合批次按最弱权限执行且与发言顺序无关，不借owner加载私人上下文', () => {
  const speakers = [{ platformUserId: 'sender-owner' }, { platformUserId: 'sender-member' }]
  const a = resolveImActor({ ...input, speakers }, resolve)
  const b = resolveImActor({ ...input, speakers: [...speakers].reverse() }, resolve)
  assert.deepEqual(a, b)
  assert.equal(a.role, 'member')
  assert.equal(a.verifiedOwner, false)
  assert.deepEqual(a.allowedToolNames, ['web_search', 'http_get'])
  assert.equal(imContextPolicy(a, bot, true).groupOwnerMemoryEnabled, false)
  assert.equal(imContextPolicy(a, bot, true).loadOwnerContext, false)
  assert.equal(imContextPolicy(a, bot, true).allowContinuityBridge, false)
  assert.equal(imCanUseTool(a, 'list_skills'), false)
  assert.equal(imCanUseTool(a, 'get_current_time'), true)
  assert.equal(imCanUseTool(a, 'ask_user'), true)
})

test('群主个人记忆要求主人角色、可信身份验证和启用开关', () => {
  const verifiedOwner = { ...resolveImActor(input, resolve), verifiedOwner: true }
  assert.equal(imCanUseGroupOwnerMemory(verifiedOwner, true), true)
  assert.equal(imCanUseGroupOwnerMemory(verifiedOwner, false), false)
  assert.equal(imCanUseGroupOwnerMemory({ ...verifiedOwner, role: 'member' }, true), false)
  assert.equal(imCanUseGroupOwnerMemory({ ...verifiedOwner, verifiedOwner: false }, true), false)
  assert.equal(imCanUseGroupOwnerMemory({ ...verifiedOwner, chatType: 'c2c', chatId: null }, true), false)
})

test('缺失发言身份使整批降到unknown，权限解析异常不转换成owner', () => {
  const actor = resolveImActor({ ...input, speakers: [{ platformUserId: 'sender-owner' }, { platformUserId: '' }] }, resolve)
  assert.equal(actor.role, 'unknown')
  assert.equal(actor.verifiedOwner, false)
  assert.deepEqual(actor.allowedToolNames, ['web_search', 'http_get'])
  assert.throws(() => resolveImActor(input, () => { throw new Error('身份查询失败') }))
  assert.throws(() => resolveImActor({ ...input, platformUserId: '' }, resolve))
  assert.throws(() => resolveImActor({ ...input, chatId: '' }, resolve))
})

test('未知身份无白名单时固定最小权限，不因null变成不限权限', () => {
  const actor = resolveImActor(input, () => ({ role: 'unknown', allowedToolNames: null }))
  assert.deepEqual(actor.allowedToolNames, defaultImTools)
  assert.equal(imCanUseTool(actor, 'delete_skill'), false)
  assert.equal(imContextPolicy(actor, bot, true).loadOwnerContext, false)
})

test('表情回应只向飞书暴露并执行，发现与派发均复用共享权限', () => {
  for (const platform of ['qq', 'telegram', 'wechat', 'feishu'] as ImPlatform[]) {
    const actor = resolveImActor({ ...input, platform }, scope => resolveImAccess(scope, { ...bot, platform }))
    assert.equal(imCanUseTool(actor, 'react'), platform === 'feishu')
    assert.deepEqual(imVisibleToolNames(actor, ['react', 'open_item', 'get_current_time']), platform === 'feishu' ? ['react', 'get_current_time'] : ['get_current_time'])
  }
})

test('主人在群聊和私聊都可使用宿主提供的生图和 Shell 工具，普通成员不可继承', () => {
  const tools = ['generate_image', 'shell']
  const actor = resolveImActor(input, resolve)
  const owner = { ...actor, chatType: 'c2c' as const, role: 'owner' as const, verifiedOwner: true }
  assert.deepEqual(imVisibleToolNames(owner, tools), tools)
  const group = { ...owner, chatType: 'group' as const }
  assert.deepEqual(imVisibleToolNames(group, tools), tools)
  for (const denied of [
    { ...group, verifiedOwner: false },
    { ...group, role: 'member' as const, verifiedOwner: false, allowedToolNames: tools },
    { ...owner, verifiedOwner: false },
    { ...owner, role: 'member' as const, allowedToolNames: tools },
  ]) {
    for (const name of tools) assert.equal(imCanUseTool(denied, name), false)
    assert.deepEqual(imVisibleToolNames(denied, tools), [])
  }
})

test('群owner私人记忆只能来自匹配Bot服务端设置，禁止跨owner或平台授权', () => {
  const actor = resolveImActor(input, resolve)
  assert.deepEqual(imContextPolicy(actor, bot, false), { isIm: true, restricted: true, loadOwnerContext: false,
    memoryEnabled: false, allowContinuityBridge: false, allowMemoryReflection: false, groupOwnerMemoryEnabled: true })
  assert.equal(imContextPolicy(actor, bot, true).memoryEnabled, true)
  assert.throws(() => imContextPolicy(actor, bot, undefined as unknown as boolean))
  for (const stored of [null, { ...bot, ownerId: 'owner-b' }, { ...bot, platform: 'telegram' as const }, { ...bot, groupOwnerMemoryEnabled: false }, { ...bot, ownerPlatformUserId: 'sender-new-owner' }])
    assert.equal(imContextPolicy(actor, stored, true).groupOwnerMemoryEnabled, false)
  assert.equal(imContextPolicy(actor, bot, true).groupOwnerMemoryEnabled, true)
  const privateActor = resolveImActor({ ...input, chatType: 'c2c', chatId: null }, resolve)
  assert.equal(imContextPolicy(privateActor, bot, true).groupOwnerMemoryEnabled, false)
  assert.equal(imContextPolicy(privateActor, bot, true).loadOwnerContext, true)
  assert.equal(imContextPolicy(privateActor, { ...bot, ownerPlatformUserId: 'sender-new-owner' }, true).loadOwnerContext, false)
  const unverified = { ...privateActor, verifiedOwner: false }
  assert.equal(imContextPolicy(unverified, bot, true).loadOwnerContext, false)
  assert.equal(imCanUseTool(unverified, 'create_skill'), false)
})

test('快照冻结后后续白名单修改不改变本轮权限，下一次解析可见撤权', () => {
  const tools = ['web_search']
  const actor = resolveImActor(input, () => ({ role: 'member', allowedToolNames: tools }))
  tools.push('delete_skill')
  assert.deepEqual(actor.allowedToolNames, ['web_search'])
  assert.equal(Object.isFrozen(actor), true)
  const revoked = resolveImActor(input, () => ({ role: 'member', allowedToolNames: [] }))
  assert.equal(imCanUseTool(revoked, 'web_search'), false)
})

test('子 Agent 工具只对主人的 IM 私聊开放，即使群聊显式授权也不可用', () => {
  const delegation = ['agent_message', 'agent_wait', 'agent_inbox', 'agent_cancel', 'agent_inspect']
  const privateInput = { ...input, chatType: 'c2c' as const, chatId: null }
  const ownerPrivate = resolveImActor(privateInput, resolve)
  const memberPrivate = resolveImActor({ ...privateInput, platformUserId: 'sender-member' }, () => ({
    role: 'member', allowedToolNames: delegation,
  }))
  const ownerGroup = resolveImActor(input, resolve)
  assert.deepEqual(imVisibleToolNames(ownerPrivate, delegation), delegation)
  for (const actor of [memberPrivate, ownerGroup]) {
    for (const tool of delegation) assert.equal(imCanUseTool(actor, tool), false)
  }
})

test('IM 场景阻止应用内打开和画布定位，保留原生文件交付', () => {
  for (const name of ['open_item', 'canvas_focus_node']) {
    assert.equal(sceneAllowsTool('im', name), false)
    assert.equal(sceneAllowsTool('default', name), true)
  }
  assert.equal(sceneAllowsTool('im', 'send_item', 'app_card'), false)
  assert.equal(sceneAllowsTool('im', 'send_item', 'native'), true)
})

test('桌面群聊的公网工具授权不能授予普通成员内网访问', () => {
  for (const platform of ['qq', 'feishu', 'telegram'] as const) {
    assert.equal(desktopImGroupToolAllowed(platform, true, [], imLocalReadPermission), true)
    assert.equal(desktopImGroupToolAllowed(platform, false, ['web_search', 'view_media', imLocalReadPermission], imLocalReadPermission), false)
  }
})
