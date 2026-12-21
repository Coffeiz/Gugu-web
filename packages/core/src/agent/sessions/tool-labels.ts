import { searcherDefinition } from '../subagent/searcher/definition.js'
import { shellOperationDescription, type ShellActivity } from '../shell-activity.js'
import { canonicalAgentToolName } from '../tools/configuration.js'
import { isFileReferenceId } from '../../contracts/file-reference.js'

/** Agent 工具气泡的稳定名称映射。工具事件只保存 toolName，显示文案随界面语言变化。 */
export const toolNames = {
  'zh-CN': {
    agent_message: '联系子 Agent',
    agent_message_target: '联系 {target}',
    agent_wait_target: '等待 {target}',
    agent_inspect_target: '查看 {target} 活动',
    agent_cancel_target: '取消 {target}',
    agent_wait: '等待子 Agent',
    agent_inbox: '检查子 Agent 信箱',
    agent_inspect: '查看子 Agent 活动',
    agent_cancel: '取消子 Agent',
    shell_directory: '查看目录', shell_directory_target: '查看目录 {target}', shell_read: '读取文件', shell_read_target: '读取 {target}',
    shell_search: '搜索内容', shell_search_target: '在 {target} 中搜索内容', shell_find: '查找文件', shell_find_target: '在 {target} 中查找文件',
    shell_check: '检查与统计', shell_check_target: '检查 {target}', shell_checks: '执行多项检查', shell_git: '查看 Git 状态', shell_git_diff: '查看 Git 差异', shell_git_history: '查看 Git 历史',
    shell_system: '查看系统信息', shell_cwd: '查看当前目录',
    shell_load: '查看系统负载', shell_hardware: '查看硬件参数', shell_processes: '查看进程',
    shell_disk: '查看磁盘用量', shell_memory: '查看内存用量',
    shell_load_processes: '查看系统负载与进程', shell_resources: '查看磁盘、内存与进程',
    shell_commands: '运行 {first}、{second} 等 {count} 条命令', shell_count: '{label} · {count} 条命令',
    shell_command_target: '运行 {target} 命令',
    shell_build: '构建项目', shell_test: '运行测试', shell_no_matches: '未找到匹配', get_current_time: '获取当前时间',
    generate_image: '生成图片', open_item: '打开文件或文件夹', view_media: '查看媒体', list_mail: '查询邮件', send_email: '发送邮件', manage_mcp_servers: '管理 MCP 服务',
    list_skills: '列出技能', update_skill: '更新技能', delete_skill: '删除技能', update_knowledge: '更新知识',
    undo_last_action: '撤销上次操作', stop_recurring: '停用周期任务', choose_no_reply: '跳过回复', set_color: '设置项目颜色',
    add_stage: '添加项目阶段', remove_stage: '移除项目阶段', rename_stage: '重命名项目阶段', set_stages: '设置项目阶段',
    update_stage: '更新项目阶段', canvas_delete_note: '删除画布便签', get_tool_schema: '查看工具参数', grep: '搜索文件内容',
    create_event: '新建日历事件', list_events: '查询日历事件', update_event: '更新日历事件', delete_event: '删除日历事件',
    list_projects: '查询项目列表', get_project: '项目详情', create_project: '新建项目', update_project: '更新项目', archive_project: '归档项目', delete_project: '删除项目',
    list_dir: '浏览目录', edit_file: '修改文件', create_file: '创建文件', rename_file: '重命名文件', move_items: '移动文件/文件夹', copy_file: '复制文件', create_folder: '新建文件夹', delete_item: '删除文件或文件夹', delete_file: '删除文件', rename_folder: '重命名文件夹', delete_folder: '删除文件夹', send_item: '发送文件', send_link_buttons: '发送链接按钮', save_attachment: '保存附件', save_uploaded_file: '保存上传文件', similar_image_search: '以图搜图', web_search: '联网搜索', image_search: '图片搜索', inspect_images: '读取图片（旧版）', deep_research: '深度研究', global_search: '站内全局搜索',
    use_skill: '调用技能', call_tool: '调用工具', search_tools: '搜索工具', create_skill: '创建技能', ask_user: '询问用户',
    list_workspaces: '查询工作区', get_workspace: '查看工作区', create_workspace: '新建工作区', update_workspace: '更新工作区', set_project_workspace: '设置项目工作区关联',
    save_knowledge: '保存知识', read_knowledge: '读取知识', remember: '记住', delete_knowledge: '删除知识', search_memory: '搜索记忆',
    list_pins: '读取置顶消息', unpin_message: '取消置顶', session_search: '搜历史对话', session_list: '列出会话', session_read: '读取会话消息', session_send: '发送咕咕消息', bind_web_session: '绑定网页会话', group_context_search: '搜当前群上下文', react: '表情回应',
    canvas_list: '列出思维画布', canvas_get: '读取思维画布', canvas_search: '搜索画布内容', canvas_focus_node: '定位画布卡片', canvas_search_placeable: '搜索可放置画布节点', canvas_create: '创建思维画布', canvas_delete: '删除思维画布', canvas_create_note: '创建画布便签', canvas_add_node: '放置画布节点', canvas_update_node: '调整画布节点', canvas_remove_node: '移除画布节点', canvas_update_note: '更新画布便签', canvas_connect: '连接画布节点', canvas_update_anchor: '调整画布连接点', canvas_disconnect: '断开画布连接', canvas_batch: '批量编排画布',
    note_search: '搜索笔记', note_get: '读取笔记', note_create: '记录笔记', note_update: '更新笔记', note_delete: '删除笔记', note_restore: '恢复笔记', note_undo: '撤销笔记记录',
    list_clients: '查询联系人', list_contacts: '查询联系人', create_client: '新建联系人', create_contact: '新建联系人', update_client: '更新联系人', update_contact: '更新联系人', delete_client: '删除联系人', delete_contact: '删除联系人', get_upcoming: '近期待办', get_dashboard_stats: '总览统计',
    list_scheduled_tasks: '查看定时任务', create_scheduled_task: '新建定时任务', update_scheduled_task: '更新定时任务', delete_scheduled_task: '删除定时任务', list_trash: '查看回收站', restore_file: '还原文件', restore_folder: '还原文件夹', permanent_delete: '永久删除', shell: '执行终端操作', web_download: '下载到文件库', http_get: '抓取网页', list_recent_attachments: '查最近暂存的附件',
  },
  'ja-JP': {
    agent_message: 'サブエージェントに連絡',
    agent_message_target: '{target} に連絡',
    agent_wait_target: '{target} を待機',
    agent_inspect_target: '{target} の活動を確認',
    agent_cancel_target: '{target} をキャンセル',
    agent_wait: 'サブエージェントを待機',
    agent_inbox: 'サブエージェントの受信箱を確認',
    agent_inspect: 'サブエージェントの活動を確認',
    agent_cancel: 'サブエージェントをキャンセル',
    shell_directory: 'ディレクトリを表示', shell_directory_target: 'ディレクトリ {target} を表示', shell_read: 'ファイルを読む', shell_read_target: '{target} を読む',
    shell_search: '内容を検索', shell_search_target: '{target} 内を検索', shell_find: 'ファイルを探す', shell_find_target: '{target} 内でファイルを探す',
    shell_check: '確認・集計', shell_check_target: '{target} を確認', shell_checks: '複数の項目を確認', shell_git: 'Git の状態を確認', shell_git_diff: 'Git の差分を確認', shell_git_history: 'Git の履歴を確認',
    shell_system: 'システム情報を表示', shell_cwd: '現在のディレクトリを表示',
    shell_load: 'システム負荷を表示', shell_hardware: 'ハードウェア情報を表示', shell_processes: 'プロセスを表示',
    shell_disk: 'ディスク使用量を表示', shell_memory: 'メモリ使用量を表示',
    shell_load_processes: 'システム負荷とプロセスを表示', shell_resources: 'ディスク・メモリ・プロセスを表示',
    shell_commands: '{first}、{second} など {count} 件のコマンドを実行', shell_count: '{label} · {count} 件のコマンド',
    shell_command_target: '{target} コマンドを実行',
    shell_build: 'プロジェクトをビルド', shell_test: 'テストを実行', shell_no_matches: '一致する結果なし', get_current_time: '現在時刻を取得',
    generate_image: '画像生成', open_item: 'ファイルまたはフォルダーを開く', view_media: 'メディアを表示', list_mail: 'メールを検索', send_email: 'メールを送信', manage_mcp_servers: 'MCP サービスを管理',
    list_skills: 'スキル一覧', update_skill: 'スキルを更新', delete_skill: 'スキルを削除', update_knowledge: '知識を更新',
    undo_last_action: '最後の操作を取り消す', stop_recurring: '繰り返しタスクを停止', choose_no_reply: '返信をスキップ', set_color: 'プロジェクトの色を設定',
    add_stage: 'プロジェクトの段階を追加', remove_stage: 'プロジェクトの段階を削除', rename_stage: 'プロジェクトの段階名を変更', set_stages: 'プロジェクトの段階を設定',
    update_stage: 'プロジェクトの段階を更新', canvas_delete_note: 'キャンバスノートを削除', get_tool_schema: 'ツールの引数を表示', grep: 'ファイルの内容を検索',
    create_event: '予定を作成', list_events: '予定を検索', update_event: '予定を更新', delete_event: '予定を削除',
    list_projects: 'プロジェクトを検索', get_project: 'プロジェクト詳細', create_project: 'プロジェクトを作成', update_project: 'プロジェクトを更新', archive_project: 'プロジェクトをアーカイブ', delete_project: 'プロジェクトを削除',
    list_dir: 'ディレクトリを閲覧', edit_file: 'ファイルを編集', create_file: 'ファイルを作成', rename_file: 'ファイル名を変更', move_items: 'ファイル/フォルダーを移動', copy_file: 'ファイルをコピー', create_folder: 'フォルダーを作成', delete_item: 'ファイルまたはフォルダーを削除', delete_file: 'ファイルを削除', rename_folder: 'フォルダー名を変更', delete_folder: 'フォルダーを削除', send_item: 'ファイルを送信', send_link_buttons: 'リンクボタンを送信', save_attachment: '添付ファイルを保存', save_uploaded_file: 'アップロードを保存', similar_image_search: '類似画像検索', web_search: 'ウェブ検索', image_search: '画像検索', inspect_images: '画像読み込み（旧版）', deep_research: '詳細調査', global_search: 'サイト内検索',
    use_skill: 'スキルを呼び出す', call_tool: 'ツールを呼び出す', search_tools: 'ツールを検索', create_skill: 'Gugu スキルを作成', ask_user: 'ユーザーに質問',
    list_workspaces: 'ワークスペースを検索', get_workspace: 'ワークスペースを表示', create_workspace: 'ワークスペースを作成', update_workspace: 'ワークスペースを更新', set_project_workspace: 'プロジェクトのワークスペース関連付けを設定',
    save_knowledge: '知識を保存', read_knowledge: '知識を読む', remember: '記憶する', delete_knowledge: '知識を削除', search_memory: '記憶を検索',
    list_pins: '固定メッセージを読む', unpin_message: '固定を解除', session_search: '過去の会話を検索', session_list: '会話一覧を表示', session_read: '会話メッセージを読む', session_send: 'Gugu メッセージを送信', bind_web_session: 'Web 会話を関連付け', group_context_search: '現在のグループ文脈を検索', react: 'リアクション',
    canvas_list: '思考キャンバス一覧', canvas_get: '思考キャンバスを読む', canvas_search: 'キャンバス内容を検索', canvas_focus_node: 'キャンバスカードを表示', canvas_search_placeable: '配置可能なノードを検索', canvas_create: '思考キャンバスを作成', canvas_delete: '思考キャンバスを削除', canvas_create_note: 'キャンバスノートを作成', canvas_add_node: 'キャンバスにノードを配置', canvas_update_node: 'キャンバスノードを調整', canvas_remove_node: 'キャンバスノードを削除', canvas_update_note: 'キャンバスノートを編集', canvas_connect: 'キャンバスノードを接続', canvas_update_anchor: 'キャンバス接続点を調整', canvas_disconnect: 'キャンバス接続を解除', canvas_batch: 'キャンバスを一括編成',
    note_search: 'ノートを検索', note_get: 'ノートを読む', note_create: 'ノートを記録', note_update: 'ノートを更新', note_delete: 'ノートを削除', note_restore: 'ノートを復元', note_undo: 'ノートの記録を取り消す',
    list_clients: '連絡先を検索', list_contacts: '連絡先を検索', create_client: '連絡先を作成', create_contact: '連絡先を作成', update_client: '連絡先を更新', update_contact: '連絡先を更新', delete_client: '連絡先を削除', delete_contact: '連絡先を削除', get_upcoming: '近日の予定', get_dashboard_stats: '概要統計',
    list_scheduled_tasks: '定期タスクを表示', create_scheduled_task: '定期タスクを作成', update_scheduled_task: '定期タスクを更新', delete_scheduled_task: '定期タスクを削除', list_trash: 'ごみ箱を表示', restore_file: 'ファイルを復元', restore_folder: 'フォルダーを復元', permanent_delete: '完全に削除', shell: 'ターミナル操作を実行', web_download: 'ファイル庫にダウンロード', http_get: 'ウェブから取得 / ページを読む', list_recent_attachments: '最近の一時添付を検索',
  },
  'en-US': {
    agent_message: 'Contact subagent',
    agent_message_target: 'Contact {target}',
    agent_wait_target: 'Wait for {target}',
    agent_inspect_target: 'Inspect {target} activity',
    agent_cancel_target: 'Cancel {target}',
    agent_wait: 'Wait for subagent',
    agent_inbox: 'Check subagent inbox',
    agent_inspect: 'Inspect subagent activity',
    agent_cancel: 'Cancel subagent',
    shell_directory: 'Browse directory', shell_directory_target: 'Browse {target}', shell_read: 'Read files', shell_read_target: 'Read {target}',
    shell_search: 'Search contents', shell_search_target: 'Search in {target}', shell_find: 'Find files', shell_find_target: 'Find files in {target}',
    shell_check: 'Inspect or count', shell_check_target: 'Inspect {target}', shell_checks: 'Run multiple checks', shell_git: 'Check Git status', shell_git_diff: 'View Git diff', shell_git_history: 'View Git history',
    shell_system: 'View system information', shell_cwd: 'View current directory',
    shell_load: 'View system load', shell_hardware: 'View hardware information', shell_processes: 'View processes',
    shell_disk: 'View disk usage', shell_memory: 'View memory usage',
    shell_load_processes: 'View system load and processes', shell_resources: 'View disk, memory, and processes',
    shell_commands: 'Run {count} commands ({first}, {second})', shell_count: '{label} · {count} commands',
    shell_command_target: 'Run {target} command',
    shell_build: 'Build project', shell_test: 'Run tests', shell_no_matches: 'No matches found', get_current_time: 'Get current time',
    generate_image: 'Generate images', open_item: 'Open file or folder', view_media: 'View media', list_mail: 'Find email', send_email: 'Send email', manage_mcp_servers: 'Manage MCP servers',
    list_skills: 'List skills', update_skill: 'Update skill', delete_skill: 'Delete skill', update_knowledge: 'Update knowledge',
    undo_last_action: 'Undo last action', stop_recurring: 'Stop recurring task', choose_no_reply: 'Skip reply', set_color: 'Set project color',
    add_stage: 'Add project stage', remove_stage: 'Remove project stage', rename_stage: 'Rename project stage', set_stages: 'Set project stages',
    update_stage: 'Update project stage', canvas_delete_note: 'Delete canvas note', get_tool_schema: 'View tool parameters', grep: 'Search file contents',
    create_event: 'Create calendar event', list_events: 'Search calendar events', update_event: 'Update calendar event', delete_event: 'Delete calendar event',
    list_projects: 'Search projects', get_project: 'Project details', create_project: 'Create project', update_project: 'Update project', archive_project: 'Archive project', delete_project: 'Delete project',
    list_dir: 'Browse directory', edit_file: 'Edit file', create_file: 'Create file', rename_file: 'Rename file', move_items: 'Move files/folders', copy_file: 'Copy file', create_folder: 'Create folder', delete_item: 'Delete file or folder', delete_file: 'Delete file', rename_folder: 'Rename folder', delete_folder: 'Delete folder', send_item: 'Send file', send_link_buttons: 'Send link buttons', save_attachment: 'Save attachment', save_uploaded_file: 'Save upload', similar_image_search: 'Reverse image search', web_search: 'Web search', image_search: 'Image search', inspect_images: 'Read images (legacy)', deep_research: 'Deep research', global_search: 'Site search',
    use_skill: 'Use skill', call_tool: 'Call tool', search_tools: 'Search tools', create_skill: 'Create Gugu skill', ask_user: 'Ask user',
    list_workspaces: 'Search workspaces', get_workspace: 'View workspace', create_workspace: 'Create workspace', update_workspace: 'Update workspace', set_project_workspace: 'Set project workspace association',
    save_knowledge: 'Save knowledge', read_knowledge: 'Read knowledge', remember: 'Remember', delete_knowledge: 'Delete knowledge', search_memory: 'Search memory',
    list_pins: 'Read pinned messages', unpin_message: 'Unpin message', session_search: 'Search conversations', session_list: 'List sessions', session_read: 'Read session messages', session_send: 'Send agent message', bind_web_session: 'Bind web session', group_context_search: 'Search group context', react: 'React',
    canvas_list: 'List canvases', canvas_get: 'Read canvas', canvas_search: 'Search canvas', canvas_focus_node: 'Locate canvas card', canvas_search_placeable: 'Search placeable nodes', canvas_create: 'Create canvas', canvas_delete: 'Delete canvas', canvas_create_note: 'Create canvas note', canvas_add_node: 'Place canvas node', canvas_update_node: 'Adjust canvas node', canvas_remove_node: 'Remove canvas node', canvas_update_note: 'Edit canvas note', canvas_connect: 'Connect canvas nodes', canvas_update_anchor: 'Adjust canvas anchor', canvas_disconnect: 'Disconnect canvas', canvas_batch: 'Arrange canvas in batch',
    note_search: 'Search notes', note_get: 'Read note', note_create: 'Record note', note_update: 'Update note', note_delete: 'Delete note', note_restore: 'Restore note', note_undo: 'Undo note creation',
    list_clients: 'Search contacts', list_contacts: 'Search contacts', create_client: 'Create contact', create_contact: 'Create contact', update_client: 'Update contact', update_contact: 'Update contact', delete_client: 'Delete contact', delete_contact: 'Delete contact', get_upcoming: 'Upcoming tasks', get_dashboard_stats: 'Dashboard stats',
    list_scheduled_tasks: 'View scheduled tasks', create_scheduled_task: 'Create scheduled task', update_scheduled_task: 'Update scheduled task', delete_scheduled_task: 'Delete scheduled task', list_trash: 'View trash', restore_file: 'Restore file', restore_folder: 'Restore folder', permanent_delete: 'Delete permanently', shell: 'Run terminal operation', web_download: 'Download to files', http_get: 'Fetch web data / read page', list_recent_attachments: 'Find recent uploads',
  },
} as const

export type ToolLabelLocale = keyof typeof toolNames

export function toolLabelLocale(locale?: string | null): ToolLabelLocale {
  return locale === 'en-US' || locale === 'ja-JP' ? locale : 'zh-CN'
}

/** 固定工具适配器只在展示时解包，保持调用和收据的实际工具名称。 */
function displayName(name: string) {
  // 仅供历史事件投影，不注册旧工具，也不改写回执。
  if (name === 'read_conversation') return 'session_read'
  if (name === 'search_conversations') return 'session_search'
  return name === 'send_file' ? 'send_item' : canonicalAgentToolName(name)
}

export function toolDisplayIdentity(name = '', input?: unknown) {
  if (name === 'call_tool' && input && typeof input === 'object') {
    const value = input as Record<string, unknown>
    const target = value.tool_name ?? value.name
    if (typeof target === 'string' && /^[\w.:-]{1,120}$/u.test(target.trim()))
      return { name: displayName(target.trim()), input: value.arguments ?? input }
  }
  return { name: displayName(name), input }
}

/** 列表只需要工具名称和文案，保留参数与结果的独立读取边界。 */
export function projectToolDisplayFields(item: {
  toolName?: unknown; toolInput?: unknown; shellDescription?: unknown; toolLabelOverride?: unknown
}) {
  const { name, input } = toolDisplayIdentity(typeof item.toolName === 'string' ? item.toolName : '', item.toolInput)
  const shellDescription = name === 'shell'
    ? shellOperationDescription(input) ?? shellOperationDescription({ description: item.shellDescription })
    : undefined
  return {
    name,
    ...(shellDescription ? { shellDescription } : {}),
    ...(typeof item.toolLabelOverride === 'string' && item.toolLabelOverride.trim()
      ? { toolLabelOverride: item.toolLabelOverride } : {}),
  }
}

export function subagentResult(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

/** 图片尺寸可单独展示。仅对可重新授权的附件和文件携带预览标识。 */
export function viewedImage(input: unknown, result: unknown) {
  const args = subagentResult(input)
  const value = subagentResult(result)
  if (!value || typeof value.mime !== 'string' || !/^image\/(?:jpeg|png|gif|webp)$/u.test(value.mime)) return
  const { width, height, mime, previewReference } = value
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return
  const image = { mime, img_width: width, img_height: height, ext: mime === 'image/jpeg' ? 'jpg' : mime.slice(6) }
  if (typeof args?.attach_id === 'string' && /^(?:[a-f0-9]{16}|[a-f0-9]{32})$/u.test(args.attach_id))
    return { ...image, attach_id: args.attach_id }
  if (typeof previewReference === 'string' && isFileReferenceId(previewReference))
    return { ...image, reference: previewReference }
  const path = value.previewPath ?? args?.path
  if (typeof path === 'string' && /^\/(?:personal|workspace|project)\//u.test(path)
    && !/[\\\x00-\x1f]/u.test(path) && path.slice(1).split('/').every(part => part && part !== '.' && part !== '..'))
    return { ...image, file_path: path }
  return image
}

/** 图片附件仍走原有投递流程，状态卡只消费可公开的结果枚举。 */
export function readImageGenerationOutcome(value: unknown) {
  const status = subagentResult(value)?.status
  if (status === 'completed' || status === 'partial' || status === 'failed' || status === 'unknown') return status
}

export function isSubagentTool(name?: string) {
  return name === 'agent_message' || name === 'agent_wait' || name === 'agent_inspect' || name === 'agent_cancel'
}

export function subagentDisplayName(agentId: string) {
  return agentId === searcherDefinition.id || agentId === 'searcher' ? searcherDefinition.name : agentId
}

export function subagentToolTarget(toolInput: unknown, toolResult: unknown, subagentNames?: ReadonlyMap<string, string>) {
  const input = subagentResult(toolInput)
  const result = subagentResult(toolResult)
  const run = subagentResult(result?.run)
  const agentId = run?.agentId ?? result?.agentId ?? input?.agentId
  const childId = run?.childId ?? result?.childId ?? input?.childId
  const listedRuns = Array.isArray(result?.runs) ? result.runs : []
  const listedAgentId = subagentResult(listedRuns[0])?.agentId
  const singleListedAgent = typeof listedAgentId === 'string' &&
    listedRuns.every(item => subagentResult(item)?.agentId === listedAgentId) ? listedAgentId : undefined
  const resolvedAgentId = agentId ?? singleListedAgent
  return typeof resolvedAgentId === 'string' && resolvedAgentId.trim()
    ? subagentDisplayName(resolvedAgentId)
    : typeof childId === 'string' ? subagentNames?.get(childId) : undefined
}

export function resolveToolDisplayLabel(options: {
  name?: string; input?: unknown; shellDescription?: unknown; override?: unknown; label?: string
}, translate: (name: string) => string | undefined, fallback: string): string {
  const { name, shellDescription, toolLabelOverride } = projectToolDisplayFields({
    toolName: options.name?.trim(), toolInput: options.input, shellDescription: options.shellDescription,
    toolLabelOverride: options.override,
  })
  if (name === 'read_file') return fallback
  if (name === 'shell') return shellDescription ?? translate(name) ?? fallback
  return toolLabelOverride?.trim() || translate(name) || options.label?.trim() || name || fallback
}

export function formatShellActivityLabel(
  activity: ShellActivity | undefined,
  translate: (key: string, values?: Record<string, string>) => string,
  showTarget = false,
) {
  if (!activity) return
  const key = `shell_${activity.action}`
  const targetedKey = `${key}_target`
  if (activity.target && (showTarget || activity.action === 'command') && Object.hasOwn(toolNames['zh-CN'], targetedKey))
    return translate(targetedKey, { target: activity.target })
  if (!Object.hasOwn(toolNames['zh-CN'], key)) return
  const count = String(activity.commandCount)
  if (activity.action === 'commands' && activity.commands?.length === 2)
    return translate(key, { first: activity.commands[0]!, second: activity.commands[1]!, count })
  const label = translate(key)
  return activity.commandCount ? translate('shell_count', { label, count }) : label
}

export function shellActivityLabel(activity: ShellActivity | undefined, locale: ToolLabelLocale, showTarget = false) {
  const labels: Readonly<Record<string, string>> = toolNames[locale]
  return formatShellActivityLabel(activity, (key, values) => labels[key]!.replace(/\{(\w+)\}/gu,
    (match, field: string) => values?.[field] ?? match), showTarget)
}
