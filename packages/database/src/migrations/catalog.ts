import { shellBackgroundWaits } from './0087_shell_background_waits.js'
import { backgroundSlots } from './0086_background_slots.js'
import { backgroundShell } from './0085_background_shell.js'
import { relayUsage } from './0084_relay_usage.js'
import { userModelPresets } from './0083_user_model_presets.js'
import { webChatAttachmentCleanup } from './0075_web_chat_attachment_cleanup.js'
import { desktopChatAttachmentDirectory } from './0074_desktop_chat_attachment_directory.js'
import { desktopSubagentExecutions } from './0073_desktop_subagent_executions.js'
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
import { desktopCheckpointContext } from './0062_desktop_checkpoint_context.js'
import { postgresCheckpointContext } from './0063_postgres_checkpoint_context.js'

import { desktopProjectSync } from './0064_desktop_project_sync.js'
import { desktopProjectSyncUnlink } from './0065_desktop_project_sync_unlink.js'

import { desktopProjectSyncDirty } from './0066_desktop_project_sync_dirty.js'

import { desktopProjectSyncDeleteTime } from './0067_desktop_project_sync_delete_time.js'

import { desktopWorkspaceSync } from './0068_desktop_workspace_sync.js'

import { desktopCanvasSync } from './0069_desktop_canvas_sync.js'

import { desktopTaskNoticeSync } from './0070_desktop_task_notice_sync.js'

import { desktopTaskNoticeFullContent } from './0071_desktop_task_notice_full_content.js'

import { scheduledTaskModel } from './0072_scheduled_task_model.js'

import { contactLinks } from './0076_contact_links.js'

import { desktopContacts } from './0077_desktop_contacts.js'

import { conversationMessageOrigin } from './0079_conversation_message_origin.js'
import { conversationSessionSendReceipts } from './0078_conversation_session_send_receipts.js'

import { workspaceLifecycle } from './0081_workspace_lifecycle.js'
import { scheduledTaskLeases } from './0082_scheduled_task_leases.js'
import { agentSessions } from './0080_agent_sessions.js'

export const logicalMigrations = [conversationRoleSequence, agentChatReceipts, ragSnapshotGeneration, contactAddress, scheduledShellGrants, imGroupDisabledNotices, desktopImReflectionJobColumns, subagentWaitDeadline, conversationPins, calendarSync, calendarSyncOAuth, subagentBackgroundWaits, desktopCheckpointContext, postgresCheckpointContext, desktopProjectSync, desktopProjectSyncUnlink, desktopProjectSyncDirty, desktopProjectSyncDeleteTime, desktopWorkspaceSync, desktopCanvasSync, desktopTaskNoticeSync, desktopTaskNoticeFullContent, scheduledTaskModel, desktopSubagentExecutions, desktopChatAttachmentDirectory, webChatAttachmentCleanup, contactLinks, desktopContacts, conversationSessionSendReceipts, conversationMessageOrigin, agentSessions, workspaceLifecycle, scheduledTaskLeases, userModelPresets, relayUsage, backgroundShell, backgroundSlots, shellBackgroundWaits] as const
