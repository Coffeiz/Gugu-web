import { attributedQuote } from '../../ir/quote.js'
import { createImMediaBudget } from '../../runtime/media-budget.js'
import { imImageFormat, imMediaFilename } from '../../runtime/media-format.js'
import { FeishuApiError, type createFeishuClient } from './client.js'
import { parseFeishuQuoteFacts, type ParsedFeishuMessage } from './message.js'

export class FeishuMediaIngressError extends Error {
  constructor(readonly code: 'feishu_media_download' | 'feishu_media_stage', readonly httpStatus?: number) {
    super('飞书附件处理未完成')
  }

  get notice() {
    return this.code === 'feishu_media_download'
      ? '暂时无法从飞书下载附件，请稍后重新发送。'
      : '飞书附件保存失败，请稍后重新发送。'
  }
}

type FeishuMediaFile = { name: string; ext: string; mime: string; bytes: Uint8Array; voice: boolean }

/** 在同一批次额度内下载飞书附件，并按消息顺序交给宿主暂存。 */
export async function processFeishuMedia(
  items: ParsedFeishuMessage['mediaItems'],
  client: Pick<ReturnType<typeof createFeishuClient>, 'downloadResource'>,
  options: { maxBytes: number; maxFiles?: number; maxFileBytes?: number; signal: AbortSignal; authorize?: () => Promise<boolean> },
  stage: (file: FeishuMediaFile, index: number) => Promise<void>,
): Promise<void> {
  const { signal, authorize } = options
  const budget = createImMediaBudget(options.maxBytes, options.maxFiles, options.maxFileBytes)
  for (const [index, item] of items.entries()) {
    signal.throwIfAborted()
    let bytes: Uint8Array
    try {
      // 单个附件按自己的上限下载，不让一个文件吃光整批额度。
      const allowance = budget.fileRemaining
      if (!allowance || authorize && !await authorize()) throw new FeishuMediaIngressError('feishu_media_download')
      bytes = await client.downloadResource(item.messageId, item.resourceKey, item.resourceType, { signal, maxBytes: allowance, ...(authorize ? { authorize } : {}) })
    } catch (error) {
      signal.throwIfAborted()
      throw new FeishuMediaIngressError('feishu_media_download', error instanceof FeishuApiError ? error.statusCode : undefined)
    }
    signal.throwIfAborted()
    if (!budget.consume(bytes.byteLength)) throw new FeishuMediaIngressError('feishu_media_download')
    const format = item.resourceType === 'image' ? imImageFormat(bytes) : null
    try {
      await stage({ ...imMediaFilename(item.fileName), mime: 'application/octet-stream', ...(format ?? {}), bytes, voice: item.isVoice }, index)
    } catch {
      signal.throwIfAborted()
      throw new FeishuMediaIngressError('feishu_media_stage')
    }
  }
}

/** 仅返回飞书查询确认属于当前会话的引用事实。 */
export async function readFeishuQuote(
  parsed: ParsedFeishuMessage,
  client: Pick<ReturnType<typeof createFeishuClient>, 'call'>,
  botOpenId: string | null,
  signal: AbortSignal,
  authorize?: () => Promise<boolean>,
) {
  const quote = parsed.quoteRequest
  if (!quote) return null
  signal.throwIfAborted()
  const response = await client.call('GET', `/open-apis/im/v1/messages/${quote.messageId}?card_msg_content_type=${quote.cardContentType}`, {
    signal, ...(authorize ? { authorize } : {}),
  })
  signal.throwIfAborted()
  const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  const data = object(response.data) ? response.data : response
  const item: unknown = Array.isArray(data.items) ? data.items[0] : null
  if (!object(item) || item.chat_id !== parsed.payload.chat_id || (item.message_id !== undefined && item.message_id !== quote.messageId)) return null
  const facts = parseFeishuQuoteFacts(item, botOpenId)
  const sender = object(item.sender) ? item.sender : {}
  const app = sender.id_type === 'app_id' || sender.sender_type === 'app'
  const self = app ? !!parsed.appId && facts.sender_id === parsed.appId : facts.sender_is_bot
  let name: unknown = sender.name
  const id = facts.sender_id
  if (!app && !self && !name && id && /^ou_[A-Za-z0-9_-]{1,128}$/.test(id)) {
    try {
      const profile = await client.call('GET', '/open-apis/contact/v3/users/' + id + '?user_id_type=open_id', {
        signal, timeoutMs: 1500, ...(authorize ? { authorize } : {}),
      })
      const user = object(profile.data) ? profile.data.user : null
      if (object(user) && user.open_id === id) name = user.name
    } catch (error) {
      signal.throwIfAborted()
      // 通讯录权限与消息权限独立，姓名不可见时仍可使用已验证的原文。
      if (!(error instanceof FeishuApiError)) throw error
    }
    signal.throwIfAborted()
    if (authorize && !await authorize()) throw new FeishuApiError('identity')
  }
  return { quoted_text: attributedQuote(facts.text, name, self === true), reply_target_sender_id: id, reply_target_is_bot: self }
}
