import { toRaw } from 'vue'
import type { ChatFile } from '../chatTypes'

// 标记仅随实时附件对象存在，历史回放不会恢复动效。每张图首次挂载时消耗一次。
const pending = new WeakSet<ChatFile>()

export function queueGeneratedImageMotion(files: readonly ChatFile[]) {
  for (const file of files) pending.add(toRaw(file))
}

export function takeGeneratedImageMotion(file: ChatFile) {
  return pending.delete(toRaw(file))
}
