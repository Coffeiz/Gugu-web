import { attributedQuote } from '../../ir/quote.js'
/** Telegram 原生事件解析；身份和权限必须由可信 Host 与 IM 用例另行校验。 */
type ObjectValue = Record<string, unknown>
type MentionFact = boolean | null
const object = (value: unknown): value is ObjectValue => value !== null && typeof value === 'object' && !Array.isArray(value)
const truthy = (value: unknown): boolean => Array.isArray(value) ? value.length > 0 : object(value) ? Object.keys(value).length > 0 : Boolean(value)
const first = (...values: unknown[]): unknown => values.find(truthy)
const string = (value: unknown): string => value === null || value === undefined ? 'None' : String(value)
const usernameOf = (value: string): string => value.replace(/^@+/, '').toLowerCase()
const textOf = (message: ObjectValue): string => String(first(message.text, message.caption) ?? '')
const entitiesOf = (message: ObjectValue): unknown => first(message.entities, message.caption_entities)

function displayName(sender: ObjectValue): string | null {
  const name = [sender.first_name, sender.last_name].map(part => typeof part === 'string' ? part.trim() : '').filter(Boolean).join(' ')
  const username = typeof sender.username === 'string' ? sender.username.trim() : ''
  return name || (username ? '@' + username : null)
}

export interface TelegramMessageOptions {
  botId: string
  ownerId: string
  botUsername: string
  botPlatformId?: string
}

export interface TelegramMedia extends ObjectValue {
  file_id: unknown
  file_size: unknown
  file_name: string
  mime_type: string
  media_type: string
}

export interface TelegramInboundPayload extends ObjectValue {
  platform: 'telegram'
  channel_id: string
  bot_id: string
  owner_user_id: string
  chat_type: 'c2c' | 'group'
  chat_id: string
  platform_user_id: string
  platform_user_name: string | null
  message_id: string
  platform_message_id: string
  platform_event_id: string
  text: string
  attention_raw_text: string
  attachments: TelegramMedia[]
  quoted_attachments: TelegramMedia[]
  attachment_source_message_id: string | null
  bot_mentioned: boolean
  native_bot_mentioned: MentionFact
  mentions_other_member: MentionFact
  mentions_other_bot: MentionFact
  has_unresolved_mention: boolean
  group_mentioned: boolean
  reply_to_message_id: string | null
  reply_to_platform_message_id: string | null
  reply_target_sender_id: string | null
  reply_target_is_bot: MentionFact
  platform_sent_ms: number | null
  sender_is_bot: false
  quoted_text: string | null
  telegram_command: string | null
  received_at: unknown
}

function integer(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null
  if (typeof value === 'boolean') return Number(value)
  if (typeof value !== 'string' || !/^[+-]?\d+$/.test(value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/** Telegram 偏移是 UTF-16；非法半个 surrogate 的位置与 Python 一致向后取整。 */
function utf16Boundary(text: string, offset: number): number {
  let position = 0
  for (const character of text) {
    if (position >= offset) break
    position += character.length
  }
  return position
}

export function telegramEntityText(text: string, entity: ObjectValue): string {
  const offset = integer(entity.offset ?? 0), length = integer(entity.length ?? 0)
  if (offset === null || length === null) return ''
  const start = Math.max(0, offset)
  return text.slice(utf16Boundary(text, start), utf16Boundary(text, start + Math.max(0, length)))
}

export function normalizeTelegramCommand(text: string, entities: readonly unknown[], botUsername: string): readonly [string, string] | null {
  for (const entity of entities) {
    if (!object(entity) || entity.type !== 'bot_command') continue
    const match = /^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?$/.exec(telegramEntityText(text, entity))
    if (!match || match[2] && match[2].toLowerCase() !== usernameOf(botUsername)) return null
    const end = (integer(entity.offset ?? 0) ?? 0) + (integer(entity.length ?? 0) ?? 0)
    return [match[1]!.toLowerCase(), text.slice(utf16Boundary(text, end)).trim()]
  }
  const match = /^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+|$)/.exec(text)
  if (!match || match[2] && match[2].toLowerCase() !== usernameOf(botUsername)) return null
  return [match[1]!.toLowerCase(), text.slice(match[0].length).trim()]
}

function mediaItem(message: ObjectValue): TelegramMedia | null {
  if (Array.isArray(message.photo)) {
    const photos = message.photo.filter((item): item is ObjectValue => object(item) && truthy(item.file_id))
    const size = (item: ObjectValue): number => typeof item.file_size === 'number' && Number.isInteger(item.file_size) ? item.file_size : 0
    const selected = photos.reduce<ObjectValue | undefined>((best, item) => !best || size(item) > size(best) ? item : best, undefined)
    if (selected) return { file_id: selected.file_id, file_size: selected.file_size ?? null, file_name: '图片.jpg', mime_type: 'image/jpeg', media_type: 'photo' }
  }
  for (const [field, name, mime] of [
    ['document', '文件', 'application/octet-stream'], ['audio', '音频', 'audio/mpeg'],
    ['voice', '语音.ogg', 'audio/ogg'], ['video', '视频.mp4', 'video/mp4'],
    ['animation', '动画.mp4', 'video/mp4'], ['video_note', '视频消息.mp4', 'video/mp4'],
  ] as const) {
    const item = message[field]
    if (object(item) && truthy(item.file_id)) return { file_id: item.file_id, file_size: item.file_size ?? null, file_name: String(first(item.file_name, name)), mime_type: String(first(item.mime_type, mime)), media_type: field }
  }
  return null
}

function nativeMentioned(message: ObjectValue, botId: string, botUsername: string): boolean {
  const entities = entitiesOf(message), username = usernameOf(botUsername), text = textOf(message)
  for (const entity of Array.isArray(entities) ? entities : []) {
    if (!object(entity)) continue
    if (entity.type === 'text_mention' && object(entity.user) && string(entity.user.id) === botId) return true
    if (entity.type === 'mention' && username && usernameOf(telegramEntityText(text, entity)) === username) return true
    if (entity.type === 'bot_command') {
      const match = /^\/[^@\s]+@([A-Za-z0-9_]+)$/.exec(telegramEntityText(text, entity))
      if (!match || username && match[1]!.toLowerCase() === username) return true
    }
  }
  return false
}

function otherMentionFacts(message: ObjectValue, botId: string, botUsername: string): readonly [MentionFact, MentionFact] {
  const entities = entitiesOf(message), text = textOf(message), username = usernameOf(botUsername)
  if (!Array.isArray(entities)) return [null, null]
  let other = false, bot = false, recognized = false, unresolved = false
  for (const entity of entities) {
    if (!object(entity)) continue
    if (entity.type === 'text_mention' && object(entity.user) && entity.user.id != null) {
      recognized = true
      if (string(entity.user.id) !== botId) { other = true; bot ||= entity.user.is_bot === true }
    } else if (entity.type === 'mention') {
      const target = usernameOf(telegramEntityText(text, entity))
      if (!target) continue
      recognized = true
      if (!username || target !== username) unresolved = true
    } else if (entity.type === 'bot_command') {
      const match = /^\/[^@\s]+@([A-Za-z0-9_]+)$/.exec(telegramEntityText(text, entity))
      if (match) {
        recognized = true
        if (username && match[1]!.toLowerCase() !== username) { other = true; bot = true }
      }
    }
  }
  return unresolved ? [other || null, bot || null] : [recognized ? other : null, recognized ? bot : null]
}

function attentionMentionFacts(message: ObjectValue, botId: string, botUsername: string): readonly [MentionFact, MentionFact, MentionFact, boolean] {
  const entities = message.entities ?? message.caption_entities, text = textOf(message), username = usernameOf(botUsername)
  const unresolvedText = /(?<![A-Za-z0-9_])@[A-Za-z0-9_]+/.test(text)
  if (!Array.isArray(entities)) return [unresolvedText ? null : false, null, null, unresolvedText]
  let current = false, otherBot = false, otherMember = false, unresolved = false
  for (const entity of entities) {
    if (!object(entity)) { unresolved = true; continue }
    if (entity.type === 'text_mention') {
      if (!object(entity.user) || entity.user.id == null) { unresolved = true; continue }
      if (string(entity.user.id) === botId) current = true
      else { otherMember = true; otherBot ||= entity.user.is_bot === true }
    } else if (entity.type === 'mention') {
      const target = usernameOf(telegramEntityText(text, entity))
      if (target && username && target === username) current = true
      else unresolved = true
    } else if (entity.type === 'bot_command') {
      const match = /^\/[^@\s]+@([A-Za-z0-9_]+)$/.exec(telegramEntityText(text, entity))
      if (match && username && match[1]!.toLowerCase() !== username) otherBot = true
    }
  }
  return unresolved ? [current || null, otherBot || null, otherMember || null, true] : [current, otherBot, otherMember, false]
}

/** 保留 Python parser 的 edited_message 兼容；轮询入口必须另行拒绝编辑事件。 */
export function normalizeTelegramMessage(update: ObjectValue, options: TelegramMessageOptions): TelegramInboundPayload | null {
  const message = first(update.message, update.edited_message)
  if (!object(message) || !object(message.chat) || !object(message.from)) return null
  const chat = message.chat, sender = message.from
  if (truthy(sender.is_bot) || sender.id == null) return null
  const media = mediaItem(message), rawText = first(message.text, message.caption) ?? '', text = typeof rawText === 'string' ? rawText : ''
  if (!text.trim() && !media || !['private', 'group', 'supergroup'].includes(String(chat.type))) return null
  const entities = entitiesOf(message)
  const command = typeof message.text === 'string' ? normalizeTelegramCommand(text, Array.isArray(entities) ? entities : [], options.botUsername) : null
  if (text.trimStart().startsWith('/') && command === null) return null
  const username = options.botUsername.trim().replace(/^@+/, '')
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const content = command ? `/${command[0]} ${command[1]}`.trim() : username ? text.replace(new RegExp(`(?<![A-Za-z0-9_])@${escaped}(?![A-Za-z0-9_])`, 'gi'), '@咕咕') : text
  const botPlatformId = options.botPlatformId ?? '', native = nativeMentioned(message, botPlatformId, options.botUsername)
  const candidate = object(message.reply_to_message) ? message.reply_to_message : null
  const reply = candidate && (candidate.chat === undefined || object(candidate.chat) && string(candidate.chat.id) === string(chat.id))
    ? candidate : null
  // 代发消息的 from 可能是 Telegram 兼容账号，不能当作原作者或当前机器人。
  const senderChat = reply && object(reply.sender_chat) ? reply.sender_chat : null
  const replySender = reply && !senderChat && object(reply.from) ? reply.from : null
  const self = !!botPlatformId && replySender?.id != null && string(replySender.id) === botPlatformId
  const mentioned = native || command !== null || self
  const other = otherMentionFacts(message, botPlatformId, options.botUsername), attention = attentionMentionFacts(message, botPlatformId, options.botUsername)
  const chatId = String(first(chat.id) ?? ''), messageId = String(first(message.message_id) ?? '')
  const key = (id: unknown): string => `${options.botId}:${chatId}:${string(id)}`
  const quotedMedia = reply ? mediaItem(reply) : null
  let quotedText = reply ? textOf(reply).trim() : ''
  if (!quotedText && quotedMedia) quotedText = `[${quotedMedia.media_type} 附件]`
  const replyId = reply?.message_id != null ? string(reply.message_id) : null
  if (chat.type !== 'private' && quotedText) {
    const author = senderChat ? senderChat.title || displayName(senderChat) : replySender && displayName(replySender)
    quotedText = attributedQuote([...quotedText].slice(0, 2000).join(''), author, self) ?? quotedText
  }
  return {
    platform: 'telegram', channel_id: options.botId, bot_id: options.botId, owner_user_id: options.ownerId,
    chat_type: chat.type === 'private' ? 'c2c' : 'group', chat_id: chatId, platform_user_id: string(sender.id),
    platform_user_name: displayName(sender),
    message_id: messageId, platform_message_id: messageId, platform_event_id: String(first(update.update_id) ?? ''), text: content, attention_raw_text: text,
    attachments: media ? [{ ...media, source_attachment_index: 0 }] : [],
    quoted_attachments: quotedMedia && replyId !== null ? [{ ...quotedMedia, source_platform_message_id: key(replyId), source_attachment_index: 0 }] : [],
    attachment_source_message_id: media && message.message_id != null ? key(message.message_id) : null,
    bot_mentioned: mentioned, native_bot_mentioned: native || command !== null ? true : attention[0],
    mentions_other_member: attention[2] ?? other[0], mentions_other_bot: attention[1] ?? other[1], has_unresolved_mention: attention[3],
    group_mentioned: chat.type !== 'private' && mentioned, reply_to_message_id: replyId, reply_to_platform_message_id: replyId,
    reply_target_sender_id: replySender?.id != null ? string(replySender.id) : null,
    reply_target_is_bot: typeof replySender?.is_bot === 'boolean' ? replySender.is_bot : null,
    platform_sent_ms: typeof message.date === 'number' && message.date > 0 && Number.isFinite(message.date) ? Math.trunc(message.date * 1000) : null,
    sender_is_bot: false, quoted_text: [...quotedText].slice(0, 2000).join('') || null,
    telegram_command: command?.[0] ?? null, received_at: message.date ?? null,
  }
}
