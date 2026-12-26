import { watch } from 'vue'
import type { ChatMessage } from '../chatTypes'

/** 仅在当前会话内浏览已加载的本人文本，首次上翻时保留未发送的草稿。 */
export function useChatInputHistory(session: () => number | null | undefined, messages: () => readonly ChatMessage[]) {
  let entries: string[] = []
  let index = 0

  function reset() {
    entries = []
    index = 0
  }

  watch(session, reset)
  function step(direction: -1 | 1, text: string) {
    if (entries[index] !== text) reset()
    if (!entries.length) {
      if (direction > 0) return
      entries = messages()
        .filter(m => m.role === 'user' && !m.speakerLabel && !m.agentMessage && !m.subagentOutput && m.text?.trim())
        .map(m => m.text)
      if (!entries.length) return
      index = entries.push(text) - 1
    }
    const next = index + direction
    if (next < 0 || next >= entries.length) return
    index = next
    const value = entries[index]
    if (index === entries.length - 1) reset()
    return value
  }

  return { step, reset }
}
