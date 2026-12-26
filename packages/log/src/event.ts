export interface RunIdentity {
  readonly ownerId: string
  readonly sessionId: string
  readonly runId: string
}

export interface RunEvent {
  readonly identity: RunIdentity
  readonly at: number
  readonly level: 'info' | 'warn' | 'error'
  readonly event: string
  readonly round?: number
  readonly attributes?: Readonly<Record<string, string | number | boolean | null>>
}

export interface AgentLog {
  readonly log: { write(event: RunEvent): void }
  diagnose(code: string, failure?: { identity: RunIdentity; phase: string; error: unknown }): void
}

import { writeLogRecord } from './jsonl.js'
import { errorFrames, failureCode, runFields, runPhase } from './redact.js'

const runtimeFailures = new Set([
  'publish_failed', 'release_failed', 'unsubscribe_failed',
  'context_release_failed', 'finalization_hook_failed', 'tool_receipt_failed',
])

/** 两端使用同一事件投影。宿主提供指纹密钥及两个独立的日志出口。 */
export function createAgentLog({ regular, diagnostic, fingerprint, now = Date.now }: {
  regular(line: string): void
  diagnostic(line: string): void
  fingerprint(value: string): string
  now?: () => number
}): AgentLog {
  const runId = ({ ownerId, sessionId, runId }: RunIdentity) => fingerprint(JSON.stringify([ownerId, sessionId, runId])).slice(0, 16)
  return {
    log: {
      write({ identity, at, level, event, round, attributes }) {
        const fields = runFields(attributes)
        writeLogRecord(regular, {
          time: new Date(at).toISOString(), level, event, run: runId(identity),
          ...(round === undefined ? {} : { round }),
          ...(Object.keys(fields).length ? { attributes: fields } : {}),
        })
      },
    },
    diagnose(code, failure) {
      const time = new Date(now()).toISOString()
      if (code === 'session_send_failed' && failure) {
        const phases = ['receipt_read', 'model_pin', 'transaction_begin', 'transaction_write', 'transaction_commit', 'notify']
        writeLogRecord(diagnostic, {
          time, level: 'error', event: 'agent.session_send.failure', run: runId(failure.identity),
          attributes: {
            phase: phases.includes(failure.phase) ? failure.phase : 'unknown',
            errorCode: failureCode(failure.error),
          },
          frames: errorFrames(failure.error),
        })
        return
      }
      if ((code === 'finalization_hook_failed' || code === 'tool_receipt_failed') && failure) {
        // 可见日志已有对应警告；异常细节只保留白名单字段和脱敏堆栈。
        writeLogRecord(diagnostic, { time, level: code === 'tool_receipt_failed' ? 'error' : 'warn',
          event: code === 'tool_receipt_failed' ? 'agent.tool_receipt.failure' : 'agent.run.finalization_failed',
          run: runId(failure.identity),
          attributes: { phase: runPhase(failure.phase), errorCode: failureCode(failure.error) },
          frames: errorFrames(failure.error) })
        return
      }
      if (code !== 'run_failed' || !failure) {
        writeLogRecord(regular, { time, level: 'error', event: 'agent.runtime.failure',
          attributes: { errorCode: runtimeFailures.has(code) ? code : 'internal_error' } })
        return
      }
      const run = runId(failure.identity)
      const attributes = { phase: runPhase(failure.phase), errorCode: failureCode(failure.error) }
      const entry = { time, level: 'error', event: 'agent.run.failure', run, attributes }
      const cause = failure.error instanceof Error && failure.error.cause instanceof Error ? failure.error.cause : null
      writeLogRecord(regular, entry)
      writeLogRecord(diagnostic, { ...entry, frames: errorFrames(failure.error),
        ...(cause ? { causeCode: failureCode(cause), causeFrames: errorFrames(cause) } : {}) })
    },
  }
}
