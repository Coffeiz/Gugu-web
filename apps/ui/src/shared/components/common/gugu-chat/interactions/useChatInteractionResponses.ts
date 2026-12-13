import { nextTick, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { respondToHttpInteraction, type ChatInteractionAccess } from './chatInteractionAccess'
import { CUSTOM_REPLY_OPTION_ID, type ChatMessage, type InteractionAnswerMode } from '../chatTypes'

export function useChatInteractionResponses(
  props: { respondToInteraction?: ChatInteractionAccess },
  sessionId: Ref<number | null>,
  interactionAnswerMode: Readonly<Ref<InteractionAnswerMode>>,
  composerRef: Readonly<Ref<{ focus?: () => void } | null>>,
  resumeStream: (id: number, runId?: string) => Promise<unknown>,
  scrollBottom: () => Promise<unknown>,
  _chatTip: (message: string) => void,
) {
  const { t } = useI18n()

  async function onInteractionSelect(message: ChatMessage, option: { id: string; label: string; token: string; selectedOptionIds?: string[]; customAnswer?: string }) {
    const interaction = message.interaction
    const currentSessionId = sessionId.value
    if (!interaction?.promptId || !currentSessionId || interaction.submitting || interaction.resolved) return
    const custom = option.id === CUSTOM_REPLY_OPTION_ID && !option.customAnswer
    if (custom && (!interaction.allowTextInput || interaction.kind === 'confirm')) return

    const resumesTool = !custom && Boolean(interaction.toolCallId)
    interaction.submitting = true
    if (!custom) interaction.customInputActive = false

    try {
      const result = await (props.respondToInteraction ?? respondToHttpInteraction)({
        action: 'select', sessionId: currentSessionId, runId: message.runId,
        promptId: interaction.promptId, token: option.token, resume: resumesTool, selectedOptionIds: option.selectedOptionIds, customAnswer: option.customAnswer,
      })
      if (result.status !== 'accepted') {
        if (result.status === 'expired' && !custom) {
          // 服务端拒绝后清除旧令牌的选择状态，保持运行历史中的卡片可见。
          interaction.resolved = true
          interaction.selectedOptionId = null
          interaction.submissionRejected = true
          interaction.responseText = result.detail ?? t('chatUi.interactionSubmitFailed')
        } else if (result.status !== 'unauthorized') {
          _chatTip(t('chatUi.interactionSubmitFailed'))
        }
        return
      }

      if (custom) {
        interaction.customInputActive = true
        if (interactionAnswerMode.value === 'composer') {
          await nextTick()
          composerRef.value?.focus?.()
        }
        return
      }

      interaction.resolved = true
      interaction.selectedOptionIds = option.selectedOptionIds
      interaction.customAnswer = interaction.emailCompose || interaction.questions?.length ? undefined : option.customAnswer
      if (option.id === '__submit_questions__' && option.customAnswer)
        interaction.questionAnswers ??= JSON.parse(option.customAnswer)
      interaction.selectedOptionId = option.id
      interaction.responseText = option.label
      if (resumesTool && !interaction.delegated && sessionId.value === currentSessionId)
        void resumeStream(currentSessionId, result.runId ?? message.runId)
    } catch {
      _chatTip(t('chatUi.interactionSubmitFailed'))
      if (!custom) {
        interaction.resolved = false
        interaction.selectedOptionId = null
      }
    } finally {
      interaction.submitting = false
    }
  }

  function onSecretSubmit(message: ChatMessage, values: Record<string, string>) {
    return resolveSecretInteraction(message, { action: 'submit', values })
  }

  function onSecretCancel(message: ChatMessage) {
    return resolveSecretInteraction(message, { action: 'cancel' })
  }

  async function resolveSecretInteraction(
    message: ChatMessage,
    request: { action: 'submit'; values: Record<string, string> } | { action: 'cancel' },
  ) {
    const interaction = message.interaction
    if (!interaction?.promptId || !interaction.secretFields?.length || interaction.submitting || interaction.resolved) return
    const cancel = request.action === 'cancel'
    const failure = cancel ? 'chatUi.interactionSubmitFailed' : 'chatUi.secretSubmitFailed'
    const currentSessionId = sessionId.value
    interaction.submitting = true
    try {
      if (!currentSessionId) throw new Error(t(failure))
      const result = await (props.respondToInteraction ?? respondToHttpInteraction)({
        action: 'secrets', sessionId: currentSessionId, runId: message.runId,
        promptId: interaction.promptId, secrets: cancel ? null : request.values,
      })
      if (result.status !== 'accepted') {
        if (result.status !== 'unauthorized') _chatTip(t(failure))
        return
      }
      interaction.resolved = true
      if (cancel) interaction.selectedOptionId = 'cancel'
      interaction.responseText = t(cancel ? 'chatUi.confirmationCancelled' : 'chatUi.secretSubmitted')
      if (result.runId && !interaction.delegated && sessionId.value === currentSessionId) void resumeStream(currentSessionId, result.runId)
    } catch {
      _chatTip(t(failure))
    } finally {
      interaction.submitting = false
    }
  }

  async function onInteractionTextSubmit(message: ChatMessage, text: string) {
    const interaction = message.interaction
    const promptId = interaction?.promptId
    const answer = text.trim()
    const currentSessionId = sessionId.value
    if (!promptId || !currentSessionId || !interaction?.allowTextInput || interaction.kind === 'confirm' || !answer
      || interaction.submitting || interaction.resolved) {
      return
    }
    interaction.submitting = true
    try {
      const result = await (props.respondToInteraction ?? respondToHttpInteraction)({
        action: 'text', sessionId: currentSessionId, runId: message.runId, promptId, text: answer,
      })
      if (result.status !== 'accepted') {
        if (result.status !== 'unauthorized') _chatTip(t('chatUi.interactionSubmitFailed'))
        return
      }
      interaction.resolved = true
      interaction.selectedOptionId = CUSTOM_REPLY_OPTION_ID
      interaction.responseText = answer
      interaction.customInputActive = false
      if (result.runId && !interaction.delegated && sessionId.value === currentSessionId) {
        void resumeStream(currentSessionId, result.runId)
        return
      }
      await nextTick()
      await scrollBottom()
    } catch {
      _chatTip(t('chatUi.interactionSubmitFailed'))
    } finally {
      interaction.submitting = false
    }
  }

  return { onInteractionSelect, onInteractionTextSubmit, onSecretSubmit, onSecretCancel }
}
