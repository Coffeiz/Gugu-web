import { agentChatReceipts } from './0050_agent_chat_receipts.js'
import { conversationRoleSequence } from './0049_conversation_role_sequence.js'

import { ragSnapshotGeneration } from './0051_rag_snapshot_generation.js'

import { contactAddress } from './0052_contact_address.js'

import { scheduledShellGrants } from './0053_scheduled_shell_grants.js'
import { imGroupDisabledNotices } from './0054_im_group_disabled_notices.js'
import { desktopImReflectionJobColumns } from './0056_desktop_im_reflection_job_columns.js'

import { subagentWaitDeadline } from './0057_subagent_wait_deadline.js'

import { conversationPins } from './0058_conversation_pins.js'
import { calendarSync } from './0059_calendar_sync.js'
import { calendarSyncOAuth } from './0060_calendar_sync_oauth.js'

import { subagentBackgroundWaits } from './0061_subagent_background_waits.js'

export const logicalMigrations = [conversationRoleSequence, agentChatReceipts, ragSnapshotGeneration, contactAddress, scheduledShellGrants, imGroupDisabledNotices, desktopImReflectionJobColumns, subagentWaitDeadline, conversationPins, calendarSync, calendarSyncOAuth, subagentBackgroundWaits] as const
