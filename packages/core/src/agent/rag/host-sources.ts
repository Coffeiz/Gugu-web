import type { SqlDataRuntime } from '../../data/runtime.js'
import { createKyselyCalendarReadPort } from '../../calendar/read-store.js'
import { createSqlMindNoteReader } from '../../mind/note-read.js'
import { createSqlMindCanvasReader } from '../../mind/canvas-read.js'
import { createKyselyScheduledTaskRagReader } from '../../tasks/task-list.js'
import { createCalendarRagSource } from './calendar-source.js'
import { createCanvasRagSource } from './canvas-source.js'
import { createNoteRagSource } from './note-source.js'
import { createProjectRagSource } from './project-source.js'
import { createScheduledTaskRagSource } from './scheduled-task-source.js'
import { createSessionRagSource } from './session-index-source.js'

/** 数据库中的领域资料使用同一组读取器。知识文件与记忆范围由宿主按当前授权注入。 */
export function createHostRagSources(core: SqlDataRuntime) {
  return {
    project: createProjectRagSource(core),
    calendar: createCalendarRagSource(createKyselyCalendarReadPort(core.db, core.backend)),
    note: createNoteRagSource(createSqlMindNoteReader(core.db, core.backend)),
    scheduled_task: createScheduledTaskRagSource(createKyselyScheduledTaskRagReader(core.db, core.backend)),
    conversation: createSessionRagSource(core.db, core.backend),
    canvas: createCanvasRagSource(createSqlMindCanvasReader(core.db, core.backend)),
  }
}
