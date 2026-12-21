import type { ChatSession } from '../chatTypes'
import { watch, type Ref } from 'vue'
import type { SessionLoadOutcome } from './useChatSessions'

/** 等待目标会话正在进行的首次加载/布局结算结束；会话切走时也解除等待。 */
export function waitForSessionSettlement(
  sessionId: Readonly<Ref<number | null>>,
  sessionSettling: Readonly<Ref<boolean>>,
  targetSessionId: number,
): Promise<void> {
  if (sessionId.value !== targetSessionId || !sessionSettling.value) return Promise.resolve()

  return new Promise((resolve) => {
    const stop = watch([sessionId, sessionSettling], ([currentId, settling]) => {
      if (currentId !== targetSessionId || !settling) {
        stop()
        resolve()
      }
    }, { flush: 'sync' })

    if (sessionId.value !== targetSessionId || !sessionSettling.value) {
      stop()
      resolve()
    }
  })
}

// 侧栏读取执行阶段，发送队列读取布尔值。两者必须在同一次更新中对齐。
export function setSidebarPhase(session: ChatSession, phase: NonNullable<ChatSession['executionPhase']>) {
  session.executionPhase = phase
  session.isRunning = phase === 'running'
}

export interface SidebarRunStatus {
  runId: string
  running: boolean
}

/** 已切换到新 Run 的会话忽略旧流迟到的开始或结束事件。 */
export function acceptsSidebarRunStatus(previous: SidebarRunStatus | undefined, next: SidebarRunStatus, fromUserEvents: boolean): boolean {
  if (!next.running) return previous?.runId === next.runId
  return fromUserEvents || !previous?.running || previous.runId === next.runId
}

interface StartupSessionRestoreOptions {
  loadSession: () => Promise<SessionLoadOutcome>
  onUnavailable: () => void
  onFailure: () => void
}

/** 启动恢复被用户后续操作取代时，不得把新会话重置成默认问候。 */
export async function restoreStartupSession(options: StartupSessionRestoreOptions) {
  const outcome = await options.loadSession()
  if (outcome === 'unavailable') options.onUnavailable()
  else if (outcome === 'failed') options.onFailure()
}

/** 当前虚拟窗口中仍未完成 Markdown/Mermaid 展示准备的消息气泡。 */
export function hasPendingMessageMarkdown(element: HTMLElement): boolean {
  const bubbles = element.querySelectorAll<HTMLElement>(
    '.msg-virtual-row .msg-bubble.md-body, .msg-virtual-row .msg-bubble.user-md',
  )
  return [...bubbles].some(bubble =>
    bubble.querySelector<HTMLElement>('.md-view')?.dataset.mermaidReady !== 'true',
  )
}
export interface SessionScrollAnchor {
  messageKey: string
  offset: number
}
