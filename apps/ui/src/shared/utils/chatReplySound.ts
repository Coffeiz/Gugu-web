/** 同一回复可能同时通过会话流和账号事件送达，已读的回复也要去重。 */
export function createChatReplySound(play: () => void) {
  const seen = new Set<string>()
  return (runId: string, visible: boolean, panel: HTMLElement | null, standalone = false) => {
    if (runId) {
      if (seen.has(runId)) return
      seen.add(runId)
      if (seen.size > 256) seen.delete(seen.values().next().value!)
    }
    if (visible && !document.hidden && document.hasFocus() &&
      (standalone || panel?.contains(document.activeElement))) return
    play()
  }
}
