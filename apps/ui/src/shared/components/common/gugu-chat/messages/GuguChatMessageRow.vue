<template>
  <GuguChatInteraction v-if="msg.role === 'interaction'" :msg="msg" :answer-mode="interactionAnswerMode" :email-tool="emailTool"
    @select="(selectedMsg, option) => $emit('interactionSelect', selectedMsg, option)"
    @text-submit="(selectedMsg, text) => $emit('interactionTextSubmit', selectedMsg, text)"
    @secret-submit="(selectedMsg, values) => $emit('secretSubmit', selectedMsg, values)"
    @secret-cancel="selectedMsg => $emit('secretCancel', selectedMsg)" />
  <div v-if="isGroupSession && msg.role === 'ai'" class="msg-speaker">{{ t('chatUi.gugu') }}</div>
  <button v-if="msg.subagentOutput" type="button" class="msg-speaker msg-speaker-subagent"
    :aria-expanded="subagentExpanded === true"
    :aria-label="msg.subagentElapsedMs === undefined ? undefined : t('chatUi.subagentDuration', { agent: memberSpeaker, duration: formatToolDuration(msg.subagentElapsedMs) })"
    @click="$emit('toggleSubagent')">
    <span class="msg-speaker-bird" aria-hidden="true"></span>
    <span>{{ memberSpeaker }}</span>
    <span v-if="msg.subagentElapsedMs !== undefined" class="msg-speaker-subagent-duration" aria-hidden="true">{{ formatToolDuration(msg.subagentElapsedMs) }}</span>
    <FlipChevron :open="subagentExpanded" aria-hidden="true" />
  </button>
  <!-- 咕咕消息（来自另一个会话的投递）用 subagent 的标题行形态：小鸟图标 + 名称，
       来源会话做成一个轻量跳转链接。标题行不做折叠，正文始终展开。 -->
  <div v-else-if="msg.agentMessage" class="msg-speaker msg-speaker-subagent agent-message-head">
    <span class="msg-speaker-bird" aria-hidden="true"></span>
    <span>{{ t('chatUi.agentMessage') }}</span>
    <GuguChatAgentMessageSource :source="msg.agentMessage" />
  </div>
  <div v-else-if="memberSpeaker" class="msg-speaker">{{ memberSpeaker }}</div>
  <div v-for="(quote, index) in userMessage.quotes" :key="`message-quote:${index}`" class="msg-quoted" :title="quote">
    {{ displayQQFaces(quote) }}
  </div>
  <!-- IM 引用/回复：单独一条浅色预览条，跟真正打的话分开显示，别把引用原文
       （可能带 markdown 表格等）直接摊平混进正文气泡（devlog 2026-07-10）。 -->
  <div v-if="msg.role !== 'ai' && (msg.quotedText || msg.files?.some(f => f.quoted))" class="msg-quoted" :title="msg.quotedText || t('chat.quotedMessage')">
    <span v-if="msg.quotedText">{{ displayQQFaces(msg.quotedText) }}</span>
    <template v-for="f in (msg.files || []).filter(f => f.quoted)" :key="`quoted:${f.file_path || f.attach_id}`">
      <img v-if="f.qq_face || isAnimatedImageFile(f)" class="msg-quoted-thumb msg-face-gif" v-lazy-face="f.file_path || f.attach_id" draggable="false" :alt="t('chat.quotedImage')" @click.stop="$emit('openFile', f)" />
      <img v-else-if="f._thumbUrl" class="msg-quoted-thumb" :src="f._thumbUrl" draggable="false" :alt="t('chat.quotedImage')" @click.stop="$emit('openFile', f)" />
      <img v-else-if="isImageFile(f)" class="msg-quoted-thumb" v-lazy-thumb="f.file_path || f.attach_id" draggable="false" :alt="t('chat.quotedImage')" @click.stop="$emit('openFile', f)" />
      <!-- 非图片引用文件（文档/压缩包等）：小 chip 展示文件名，可点开预览。
           之前两头都不渲染（msg-files 又排除 quoted），引用条看起来是空的。 -->
      <button v-else type="button" class="msg-quoted-file" :title="attachmentName(f)" @click.stop="$emit('openFile', f)">
        <component :is="fileListIcon(f.ext)" :size="14" aria-hidden="true" />
        {{ attachmentName(f) }}
      </button>
    </template>
  </div>
  <div v-if="messageFiles.length" class="msg-files" :class="{ 'has-image-gallery': imageCount > 1 && !msg.generatedImageToolCallId }">
    <template v-for="f in messageFiles" :key="f.file_path || f.attach_id || f.name">
    <!-- 语音条：点一下播放（带鉴权拉 blob），不是文件卡 -->
    <template v-if="f.kind === 'voice'">
    <div class="msg-voice-wrap">
      <div class="msg-voice" :class="{ playing: voicePlayingId === f.attach_id }"
           @click="$emit('toggleVoice', f)" :title="t('chat.clickPlayVoice')">
        <span class="mv-btn">
          <Icon name="media.pause" v-if="voicePlayingId === f.attach_id" :size="13" />
          <Icon name="media.play-fill" v-else :size="13" />
        </span>
        <span class="mv-wave"><i v-for="n in 13" :key="n" :style="{ height: `${voiceBars[n - 1]}%` }" /></span>
        <span class="mv-dur">{{ fmtDur(f.duration) }}</span>
        <button v-if="f.transcript || f.transcript_status" class="msg-voice-transcript-toggle"
                type="button" @click.stop="toggleTranscript(f)"
                :aria-expanded="isTranscriptOpen(f)"
                :aria-label="f.transcript_status === 'failed' ? t('chat.transcriptionFailed') : (isTranscriptOpen(f) ? t('chat.hideTranscription') : t('chat.showTranscription'))"
                :title="f.transcript_status === 'failed' ? t('chat.transcriptionFailed') : (isTranscriptOpen(f) ? t('chat.hideTranscription') : t('chat.showTranscription'))">
          {{ f.transcript_status === 'failed' ? '!' : (isTranscriptOpen(f) ? '−' : $t('pageUi.transcript')) }}
        </button>
      </div>
    </div>
    <div v-if="f.transcript && isTranscriptOpen(f)" class="msg-voice-transcript">{{ f.transcript }}</div>
    <div v-else-if="f.transcript_status === 'empty' && isTranscriptOpen(f)" class="msg-voice-transcript">{{ t('chat.transcriptionEmpty') }}</div>
    </template>
    <GuguChatGeneratedImage v-else-if="msg.generatedImageToolCallId && isImageFile(f)" :file="f"
      :initial-aspect-ratio="generatedImageRatio" :seed="imageGenerationCallKey(msg, msg.generatedImageToolCallId)"
      @open="$emit('openFile', $event)" />
    <button v-else-if="f.qq_face || isImageFile(f)" type="button" class="msg-image-attachment"
            :class="{ 'msg-image-attachment--sticker': f.qq_face }"
            :aria-label="f.qq_face ? t('chat.viewEmoji') : attachmentName(f)" @click="$emit('openFile', f)">
      <img v-if="f.qq_face || isAnimatedImageFile(f)" v-lazy-face="f.file_path || f.attach_id"
           draggable="false" :alt="f.qq_face ? t('chat.viewEmoji') : attachmentName(f)" />
      <img v-else-if="f._thumbUrl" :src="f._thumbUrl" draggable="false" :alt="attachmentName(f)" />
      <img v-else v-lazy-thumb="f.file_path || f.attach_id" decoding="async" draggable="false" :alt="attachmentName(f)" />
    </button>
    <div v-else class="chat-file-card-actions chat-attachment-card">
      <button type="button" class="chat-object-card" data-object-type="file"
              :data-chat-file-reference="f.file_path"
              :title="canPreview(f) ? t('chat.preview') : t('chat.download')"
              @click="$emit('openFile', f)">
        <span class="chat-object-file-identity">
          <span class="chat-object-file-icon" :style="{ '--chat-file-icon-color': fileIconColor(f.ext) }" aria-hidden="true">
            <component :is="fileListIcon(f.ext)" :size="20" />
          </span>
          <span class="chat-object-card-title">{{ attachmentName(f) }}</span>
        </span>
        <span class="chat-object-card-details">
          <span class="chat-object-card-fact">
            <span class="chat-object-card-fact-label">{{ t('files.size') }}</span>
            <span class="chat-object-card-fact-value">{{ fmtSize(f.size_bytes ?? f.size) }}</span>
          </span>
        </span>
      </button>
      <button type="button" class="chat-file-card-download" :title="t('chat.download')"
              :aria-label="t('chat.download')" @click="$emit('download', f)">
        <Icon name="action.down" :size="16" />
      </button>
    </div>
    </template>
  </div>
  <GuguChatCitations v-if="msg.role === 'ai' && (msg.text?.trim() || msg.html?.trim())"
    :html="assistantHtml" :text="displayed" :presenting="presenting" :sources="sources"
    :snapshot-message="sessionId && msg.dbId ? JSON.stringify([sessionId, msg.dbId, msg._createdAt ?? '']) : undefined"
    @body-click="onBodyClick" />
  <!-- 用户消息也走 MD 渲染（sanitize 后），和 AI 气泡同一条链路；样式差异由
       .user-md 在 GuguChat.vue 里按紫底气泡重映射。输入框侧保持纯文本不渲染。 -->
  <template v-else-if="!isQqAttachmentPlaceholder && (visibleUserText.trim() || msg.references?.length)">
    <Transition
      :css="false"
      @before-enter="prepareSubagentEnter"
      @enter="animateSubagentEnter"
      @after-enter="cleanupSubagentTransition"
      @enter-cancelled="cancelSubagentTransition"
      @before-leave="prepareSubagentLeave"
      @leave="animateSubagentLeave"
      @after-leave="cleanupSubagentTransition"
      @leave-cancelled="cancelSubagentTransition"
    >
      <div v-if="!msg.subagentOutput || subagentExpanded" class="message-body-reveal" :class="{ 'is-subagent': msg.subagentOutput }">
        <div class="message-body-reveal-inner">
          <div class="msg-bubble" :class="msg.agentMessage || msg.role === 'member' ? 'md-body' : 'user-md'" @click="onBodyClick">
            <template v-if="inlineQqMessage">
              <template v-for="(part, index) in inlineQqMessage.parts" :key="index">
                <button v-if="part.file" type="button" class="msg-image-attachment msg-qq-inline-image"
                  :aria-label="attachmentName(part.file)" @click.stop="$emit('openFile', part.file)">
                  <img v-lazy-thumb="part.file.attach_id" draggable="false" :alt="attachmentName(part.file)" />
                </button>
                <MarkdownView v-else-if="part.text?.trim()" :html="renderChatMd(displayQQFaces(part.text), msg.references)"
                  :text="part.text" chat render-math />
              </template>
            </template>
            <MarkdownView v-else :html="(!userMessage.quotes.length ? msg.html : undefined) ?? renderChatMd(displayQQFaces(visibleUserText), msg.references)" :text="visibleUserText" chat render-math />
          </div>
        </div>
      </div>
    </Transition>
  </template>
  <div v-if="msg.runOutcome && (msg.role === 'user' || msg.runOutcome.errorCode === 'insufficient_credits')" class="msg-run-outcome" :class="{ 'is-credit-error': msg.runOutcome.errorCode === 'insufficient_credits' }" role="status">
    <Icon v-if="msg.runOutcome.status !== 'interrupted'" name="status.warning" :size="15" tone="danger" />
    <template v-if="msg.runOutcome.errorCode === 'insufficient_credits'">
      <span class="msg-run-outcome-label">{{ t('auth.insufficientCredits') }}</span>
      <ActionButton v-if="billingUrl" fit :href="billingUrl" target="_blank" rel="noopener noreferrer">
        {{ t('auth.openBilling') }}
      </ActionButton>
    </template>
    <template v-else>
      <span class="msg-run-outcome-label">
        {{ t(msg.runOutcome.status === 'interrupted' ? 'chatUi.runInterrupted' : isUnconfirmedOutcome(msg.runOutcome) ? 'chatUi.runUnconfirmed' : 'chatUi.runFailed') }}
      </span>
      <button v-if="retryAction?.available(msg)" type="button" class="msg-run-retry" @click.stop="retryAction.retry(msg)">
        <Icon name="action.refresh" :size="13" />{{ t('chatUi.sessionListRetry') }}
      </button>
      <span v-if="runOutcomeDetail" class="msg-run-detail">{{ runOutcomeDetail }}</span>
    </template>
  </div>
  <!-- 卡片与正文共用应用内导航；外部链接由浏览器打开。 -->
  <div v-if="msg.linkButtons?.buttons?.length" class="msg-link-buttons interaction-bubble" role="group" :aria-label="msg.linkButtons.message || t('chatUi.gugu')">
    <div v-if="msg.linkButtons.message" class="interaction-body">{{ displayQQFaces(msg.linkButtons.message) }}</div>
    <div class="interaction-actions" @click="emit('actionClick', $event)">
      <ActionButton v-for="b in msg.linkButtons.buttons" :key="b.id" class="interaction-option" fit
                    :href="b.url" :target="/^gugu:\/\//i.test(b.url) ? undefined : '_blank'"
                    rel="noopener noreferrer" :aria-label="b.label">
        {{ b.label }}
      </ActionButton>
    </div>
  </div>
  <div v-if="visibleTimestamp || showCopy" class="msg-footer">
    <span v-if="visibleTimestamp" class="msg-time">{{ visibleTimestamp }}</span>
    <button v-if="showCopy" class="msg-copy-btn" @click="$emit('copy', msg)" :title="t('chat.copy')">
      <Icon name="status.success" v-if="copiedId === msg.id" :size="11" />
      <Icon name="action.copy"  v-else :size="11" />
    </button>
    <button v-if="canPin && canQuoteMessage" type="button" class="msg-copy-btn"
            :aria-pressed="pinned" :title="t(pinned ? 'chatUi.unpin' : 'chatUi.pin')" :aria-label="t(pinned ? 'chatUi.unpin' : 'chatUi.pin')"
            @click="$emit('pin', msg)"><RiPushpinLine size="12px" aria-hidden="true" /></button>
    <button v-if="canQuoteMessage" type="button" class="msg-copy-btn"
            :title="t('chatUi.quoteMessage')" :aria-label="t('chatUi.quoteMessage')" @click="$emit('quote', msg)">
      <RiReplyLine size="12px" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { RiPushpinLine, RiReplyLine } from '@remixicon/vue'
import FlipChevron from '@/components/common/controls/FlipChevron.vue'
import Icon from '@/components/common/icons/Icon.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { useI18n } from 'vue-i18n'
import { computed, inject, ref } from 'vue'
import { splitChatMessageQuotes } from './cards/chatDocText'
import { selectionMessageText } from '../../selection/selectionDraft'
import { translateAgentError } from '@/i18n'
/**
 * 单条消息展示：只接收消息对象和展示回调，不直接读取全局 Store、不直接修改会话数组。
 * 播放语音、打开/下载文件、复制正文、代码块复制和 gugu:// 协议链接都通过事件转发给
 * GuguChat.vue（这些动作牵涉共享的单实例状态——当前播放的语音、预览 Store、剪贴板——
 * 暂时仍由主组件持有，Phase 2/4 会把其中一部分收进对应 composable）。
 */
import MarkdownView from '@/components/common/content/MarkdownView.vue'
import GuguChatCitations from './GuguChatCitations.vue'
import GuguChatAgentMessageSource from './GuguChatAgentMessageSource.vue'
import GuguChatGeneratedImage from './GuguChatGeneratedImage.vue'
import type { ChatSource } from '../sessions/chatSources'
import GuguChatInteraction from '../interactions/GuguChatInteraction.vue'
import { findClickedChatReference, type ChatMessage, type ChatFile, type ChatReference, type InteractionAnswerMode } from '../chatTypes'
import { renderMdStream, renderChatMd } from './markdown'
import { useStreamText } from '../run/useStreamText'
import {
  isImageFile, isAnimatedImageFile, canPreview, attachmentName,
  fmtSize, fmtDur, displayQQFaces,
} from './messageDisplay'
import { isUnconfirmedOutcome, chatRetryKey, chatBillingUrlKey, chatAttachmentImageKey } from '../messages/chatPresentationAccess'
import { makeLazyThumbDirective } from './lazyThumbDirective'
import { fileIconColor, fileListIcon } from '@/utils/fileTypes'
import { formatToolDuration, imageGenerationCallKey } from './tools/toolActivity'
const props = defineProps<{
  canPin?: boolean
  pinned?: boolean
  msg: ChatMessage
  generatedImageRatio?: number
  emailTool?: { status: ChatMessage['toolStatus']; result: unknown }
  timestamp?: string
  sources?: readonly ChatSource[]
  sessionId: number | null
  subagentExpanded?: boolean
  hasFollowingMessage?: boolean
  isGroupSession: boolean
  interactionAnswerMode: InteractionAnswerMode
  copiedId: number | null
  voicePlayingId: string | null
  voiceBars: number[]
}>()
const userMessage = computed(() => {
  const body = selectionMessageText(props.msg.text ?? '', props.msg.references)
  return props.msg.role === 'user' && !props.msg.quotedText ? splitChatMessageQuotes(body) : { body, quotes: [] }
})
const visibleUserText = computed(() => userMessage.value.body)
const inlineQqMessage = computed(() => {
  if (props.msg.role !== 'user' && props.msg.role !== 'member') return null
  const text = visibleUserText.value
  const parts: Array<{ text: string; file?: ChatFile }> = []
  const used = new Set<ChatFile>()
  let cursor = 0
  for (const match of text.matchAll(/\[QQ图片:([a-zA-Z0-9_-]{1,128})\]/gu)) {
    const file = props.msg.files?.find(item => !item.quoted && item.attach_id === match[1] && isImageFile(item))
    if (!file) continue
    parts.push({ text: text.slice(cursor, match.index) }, { text: '', file })
    used.add(file)
    cursor = match.index + match[0].length
  }
  if (!used.size) return null
  parts.push({ text: text.slice(cursor) })
  return { parts, used }
})
const messageFiles = computed(() => props.msg.files?.filter(file => !file.quoted && !inlineQqMessage.value?.used.has(file)) ?? [])
const imageCount = computed(() => messageFiles.value.filter(file => !file.qq_face && isImageFile(file)).length)
const isQqAttachmentPlaceholder = computed(() =>
  (props.msg.role === 'user' || props.msg.role === 'member')
  && props.msg.text?.trim() === '[QQ 附件]'
  && !props.msg.references?.length
  && props.msg.files?.some(file => !file.quoted),
)
const canQuoteMessage = computed(() => (props.msg.role === 'ai' || props.msg.role === 'user') && !props.msg.streaming && Boolean(props.msg.text?.trim()))
const showCopy = computed(() => props.msg.role !== 'tool' && props.msg.role !== 'interaction' && Boolean(props.msg.text?.trim()))
const { displayed, presenting } = useStreamText(() => ({
  key: `${props.sessionId}:${props.msg._syncKey ?? props.msg.id}`,
  text: props.msg.role === 'ai' ? props.msg.text ?? '' : '',
  streaming: props.msg.role === 'ai' && Boolean(props.msg.streaming),
  hasFollowingMessage: Boolean(props.hasFollowingMessage),
}))
const assistantHtml = computed(() => {
  if (!presenting.value) return props.msg.html ?? renderChatMd(props.msg.text, props.msg.references)
  return renderMdStream(displayed.value)
})
const visibleTimestamp = computed(() => {
  const { msg, timestamp } = props
  if (!timestamp || msg.role === 'interaction') return undefined
  if (msg.role !== 'ai') return timestamp
  if (!msg.text?.trim()) {
    const files = msg.files?.filter(file => !file.quoted) ?? []
    const onlyFileCards = files.length > 0 && files.every(file => file.kind !== 'voice' && !file.qq_face)
    return msg.linkButtons?.buttons.length || onlyFileCards ? undefined : timestamp
  }
  const html = assistantHtml.value
  if (!html.includes('class="chat-object-cards')) return timestamp
  const content = document.createElement('template')
  content.innerHTML = html
  const blocks = [...content.content.childNodes].filter(node => node.nodeType === Node.ELEMENT_NODE || node.textContent?.trim())
  return blocks.length && blocks.every(node => node instanceof Element && node.classList.contains('chat-object-cards'))
    ? undefined : timestamp
})
const { t } = useI18n()
const memberSpeaker = computed(() => props.msg.subagentOutput ? props.msg.speakerLabel || t('chatUi.subagent')
  : props.isGroupSession && props.msg.role === 'member' ? props.msg.speakerLabel : undefined)
const openTranscripts = ref(new Set<string>())
const dismissedTranscripts = ref(new Set<string>())
function transcriptKey(file: ChatFile) {
  return String(file.attach_id || file.file_path || file.name || 'voice')
}
function isTranscriptOpen(file: ChatFile) {
  const key = transcriptKey(file)
  return openTranscripts.value.has(key)
    || (Boolean(file.transcript) && !dismissedTranscripts.value.has(key))
}
function toggleTranscript(file: ChatFile) {
  const key = transcriptKey(file)
  const next = new Set(openTranscripts.value)
  const dismissed = new Set(dismissedTranscripts.value)
  if (isTranscriptOpen(file)) {
    next.delete(key)
    dismissed.add(key)
  } else {
    dismissed.delete(key)
    next.add(key)
  }
  openTranscripts.value = next
  dismissedTranscripts.value = dismissed
}
const retryAction = inject(chatRetryKey, null)
const runOutcomeDetail = computed(() => {
  const outcome = props.msg.runOutcome
  if (!outcome || outcome.status === 'interrupted') return ''
  if (outcome.errorCode === 'interaction_resume_timeout') return t('chatUi.resumeTimeoutDetail')
  if (outcome.errorCode === 'minimax_balance_insufficient') return t('chatUi.minimaxBalanceInsufficient')
  if (outcome.errorCode === 'tool_result_unknown') return t('chatUi.toolResultUnknown')
  if (!outcome.messageKey) return outcome.message ?? ''
  return translateAgentError(outcome.messageKey, outcome.messageParams)
})

const emit = defineEmits<{
  toggleSubagent: []
  copy: [msg: ChatMessage]
  quote: [msg: ChatMessage]
  pin: [msg: ChatMessage]
  toggleVoice: [file: ChatFile]
  openFile: [file: ChatFile]
  download: [file: ChatFile]
  actionClick: [e: MouseEvent]
  interactionSelect: [msg: ChatMessage, option: { id: string; label: string; token: string; selectedOptionIds?: string[]; customAnswer?: string }]
  interactionTextSubmit: [msg: ChatMessage, text: string]
  secretSubmit: [msg: ChatMessage, values: Record<string, string>]
  secretCancel: [msg: ChatMessage]
  referenceClick: [reference: ChatReference]
}>()

const readBillingUrl = inject(chatBillingUrlKey, () => undefined)
const billingUrl = computed(() => readBillingUrl?.())
const readAttachmentImage = inject(chatAttachmentImageKey, undefined)
const vLazyThumb = makeLazyThumbDirective('card', readAttachmentImage)
// QQ 表情需要保留 GIF/动画 WebP，不能走会转成 JPEG 的 card 缩略图端点。
const vLazyFace = makeLazyThumbDirective('full', readAttachmentImage)

function onBodyClick(event: MouseEvent) {
  // gugu:// 动作链接交给主聊天组件统一拦截，避免浏览器把自定义协议当成外部请求。
  emit('actionClick', event)
  const reference = findClickedChatReference(event.target, props.msg.references)
  if (reference) emit('referenceClick', reference)
}

const subagentTransition = 'height var(--motion-hover-card) var(--motion-ease-emphasis), opacity var(--motion-hover-card) var(--motion-ease-standard)'
const subagentTransitionCleanups = new WeakMap<HTMLElement, () => void>()
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function prepareSubagentEnter(element: Element) {
  if (!props.msg.subagentOutput) return
  const node = element as HTMLElement
  node.style.height = '0px'
  node.style.opacity = '0'
  node.style.overflow = 'hidden'
}

function prepareSubagentLeave(element: Element) {
  if (!props.msg.subagentOutput) return
  const node = element as HTMLElement
  node.style.height = `${node.getBoundingClientRect().height}px`
  node.style.opacity = '1'
  node.style.overflow = 'hidden'
}

function animateSubagent(element: Element, targetHeight: string, targetOpacity: string, done: () => void) {
  if (!props.msg.subagentOutput || prefersReducedMotion()) {
    done()
    return
  }
  const node = element as HTMLElement
  subagentTransitionCleanups.get(node)?.()
  let finished = false
  let timer: number | undefined
  const finish = () => {
    if (finished) return
    finished = true
    node.removeEventListener('transitionend', onEnd)
    if (timer !== undefined) window.clearTimeout(timer)
    subagentTransitionCleanups.delete(node)
    done()
  }
  const onEnd = (event: TransitionEvent) => {
    if (event.target === node && event.propertyName === 'height') finish()
  }
  node.addEventListener('transitionend', onEnd)
  // 强制回流锁定首帧起始高度，避免虚拟列表测到终态直接跳开。
  void node.offsetHeight
  node.style.transition = subagentTransition
  requestAnimationFrame(() => {
    if (finished) return
    node.style.height = targetHeight
    node.style.opacity = targetOpacity
  })
  timer = window.setTimeout(finish, 380)
  subagentTransitionCleanups.set(node, () => {
    if (finished) return
    finished = true
    node.removeEventListener('transitionend', onEnd)
    if (timer !== undefined) window.clearTimeout(timer)
    subagentTransitionCleanups.delete(node)
  })
}

function animateSubagentEnter(element: Element, done: () => void) {
  const node = element as HTMLElement
  animateSubagent(node, `${node.scrollHeight}px`, '1', done)
}

function animateSubagentLeave(element: Element, done: () => void) {
  animateSubagent(element, '0px', '0', done)
}

function cancelSubagentTransition(element: Element) {
  const node = element as HTMLElement
  subagentTransitionCleanups.get(node)?.()
  cleanupSubagentTransition(node)
}

function cleanupSubagentTransition(element: Element) {
  const node = element as HTMLElement
  node.style.height = ''
  node.style.opacity = ''
  node.style.overflow = ''
  node.style.transition = ''
}
</script>

<style scoped>
.msg-voice-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}

.msg-voice-transcript-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: var(--surface-soft);
  color: var(--content-secondary);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  opacity: 0.88;
  transition: color var(--motion-hover-control) var(--motion-ease-standard),
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    opacity var(--motion-hover-control) var(--motion-ease-standard);
}

.msg-voice-transcript-toggle:hover {
  background: var(--surface-soft-hover);
  color: var(--content-primary);
  opacity: 1;
}

.msg-voice-transcript-toggle:focus-visible {
  outline: 2px solid var(--input-border-focus);
  outline-offset: 1px;
}

.msg-voice-transcript {
  max-width: min(34rem, 80vw);
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--surface-glass);
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.message-body-reveal, .message-body-reveal-inner { display: contents; }
.message-body-reveal.is-subagent { display: block; width: 100%; min-width: 0; overflow: hidden; }
.is-subagent > .message-body-reveal-inner { display: block; min-width: 0; padding-block-start: var(--space-1); }

.msg-run-detail { color: var(--text-secondary); flex-basis: 100%; text-align: end; overflow-wrap: anywhere; }
.msg-run-retry {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}
.msg-run-retry:hover { background: var(--status-danger-bg); color: var(--color-danger); }
.msg-run-outcome {
  align-items: center;
  justify-content: flex-end;
  display: flex;
  flex-wrap: wrap;
  gap: 3px 7px;
  max-width: min(100%, 34rem);
  margin-top: 4px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.45;
}

.msg-run-outcome.is-credit-error {
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--danger-button-border);
  border-radius: var(--radius-xs);
  background: var(--status-danger-bg);
  font-size: var(--font-size-sm);
}

.msg-run-outcome-label {
  color: var(--color-danger, #b85b59);
  font-weight: 600;
}

/* 咕咕消息的标题行：跟 subagent 标题行同构，来源链接独立可点。 */
.agent-message-head { gap: var(--space-2); }
</style>
