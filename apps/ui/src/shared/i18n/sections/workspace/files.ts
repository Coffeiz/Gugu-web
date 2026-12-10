export const filesUi = {
  'zh-CN': { overwriteTitle: '确认覆盖文件', overwriteMessage: '将替换 {count} 个现有文件的内容。', dropToUpload: '松开以上传文件', uploadTitle: '上传文件', dropOr: '拖入文件，或', choose: '点击选择', supported: '支持 PSD · PDF · ZIP · PNG 等任意格式', remove: '移除', addMore: '继续添加文件', putInProject: '放入项目', optional: '选填', unlinked: '不关联', pending: '待开始', active: '进行中', done: '已完成', undated: '未设置日期', noProjects: '暂无项目，将以未分类形式上传', uploadLocation: '上传位置', putInFolder: '放入文件夹', root: '项目根目录', noFolders: '暂无文件夹，文件将放在项目根目录', currentFolder: '当前文件夹', stage: '阶段标签', unmarked: '不标记', cancel: '取消', uploading: '上传中…', confirmUpload: '确认上传', folderType: '文件夹', itemCount: '{count} 项', downloadZip: '下载为 ZIP', removeFromCanvas: '从画布移除', deletedSnapshot: '已删除，仅保留快照', personalFiles: '个人文件', downloadsFolder: '下载', projectFiles: '项目文件', trash: '回收站', year: '{year} 年', month: '{month} 月' },
  'ja-JP': { overwriteTitle: 'ファイルの上書きを確認', overwriteMessage: '既存のファイル {count} 件の内容を置き換えます。', dropToUpload: '離してファイルをアップロード', uploadTitle: 'ファイルをアップロード', dropOr: 'ファイルをドロップ、または', choose: '選択', supported: 'PSD・PDF・ZIP・PNG など任意の形式に対応', remove: '削除', addMore: 'ファイルを追加', putInProject: 'プロジェクトに追加', optional: '任意', unlinked: '関連付けない', pending: '未開始', active: '進行中', done: '完了', undated: '日付なし', noProjects: 'プロジェクトがありません。未分類としてアップロードします', uploadLocation: 'アップロード先', putInFolder: 'フォルダーに追加', root: 'プロジェクト直下', noFolders: 'フォルダーがありません。プロジェクト直下に保存します', currentFolder: '現在のフォルダー', stage: 'ステージタグ', unmarked: 'タグなし', cancel: 'キャンセル', uploading: 'アップロード中…', confirmUpload: 'アップロードを確定', folderType: 'フォルダー', itemCount: '{count} 件', downloadZip: 'ZIP をダウンロード', removeFromCanvas: 'キャンバスから削除', deletedSnapshot: '削除済み、スナップショットのみ保持', personalFiles: '個人ファイル', downloadsFolder: 'ダウンロード', projectFiles: 'プロジェクトファイル', trash: 'ごみ箱', year: '{year} 年', month: '{month} 月' },
  'en-US': { overwriteTitle: 'Confirm file replacement', overwriteMessage: 'This will replace the contents of {count} existing file(s).', dropToUpload: 'Release to upload files', uploadTitle: 'Upload files', dropOr: 'Drop files here, or', choose: 'choose files', supported: 'PSD · PDF · ZIP · PNG and other formats supported', remove: 'Remove', addMore: 'Add more files', putInProject: 'Add to project', optional: 'Optional', unlinked: 'No project', pending: 'Not started', active: 'In progress', done: 'Completed', undated: 'No date', noProjects: 'No projects; files will be uploaded as unclassified', uploadLocation: 'Upload location', putInFolder: 'Add to folder', root: 'Project root', noFolders: 'No folders; files will be placed in the project root', currentFolder: 'Current folder', stage: 'Stage tag', unmarked: 'No tag', cancel: 'Cancel', uploading: 'Uploading…', confirmUpload: 'Confirm upload', folderType: 'Folder', itemCount: '{count} items', downloadZip: 'Download as ZIP', removeFromCanvas: 'Remove from canvas', deletedSnapshot: 'Deleted; snapshot retained', personalFiles: 'Personal files', downloadsFolder: 'Downloads', projectFiles: 'Project files', trash: 'Trash', year: '{year}', month: '{month}' },
} as const

Object.assign(filesUi['zh-CN'], {
  loading: '加载中…', loadMoreFolders: '加载更多文件夹',
  desktopReferenceOnly: '请在已连接该工作区的咕咕桌面应用中打开此文件。',
  fileNameWithoutExtension: '文件名（不含后缀）', fileExtension: '文件后缀', extensionInvalid: '请输入 1 到 10 位字母、数字、下划线或连字符；不能使用 FILE。',
  compress: '压缩', extract: '解压', archiveCompressTitle: '压缩所选内容', archiveExtractTitle: '解压文件',
  archiveCompressHint: '所选文件与文件夹将在当前目录打包为 ZIP；源内容上限为 512 MB。',
  archiveExtractHint: '压缩包保留在当前目录，并在旁边新建文件夹解压；可修改文件夹名称。',
  archiveName: '压缩包名称', archiveFolderName: '解压文件夹名称',
  archiveSelectionChanged: '选中的项目已变化，请重新选择后再压缩。',
  archiveUnsupportedSpace: '该文件空间暂不支持压缩与解压。', archiveCrossSpace: '不能跨空间压缩。',
  archiveSameParent: '请选择同一目录中的文件和文件夹。', archiveInvalidName: '请输入压缩包名称。', archiveInvalidFolderName: '请输入解压文件夹名称。',
  archiveCreated: '已创建 {name}', archiveExtracting: '解压中…',
  archiveFailed: '操作失败，请稍后重试。',
  downloadFailed: '下载失败，请稍后重试。',
})
Object.assign(filesUi['ja-JP'], { loading: '読み込み中…', loadMoreFolders: 'フォルダーをさらに表示', desktopReferenceOnly: 'このワークスペースに接続済みの GUGU デスクトップアプリでファイルを開いてください。' })
Object.assign(filesUi['en-US'], { loading: 'Loading…', loadMoreFolders: 'Load more folders', desktopReferenceOnly: 'Open this file in the GUGU desktop app connected to this workspace.' })
Object.assign(filesUi['ja-JP'], {
  fileNameWithoutExtension: 'ファイル名（拡張子なし）', fileExtension: 'ファイル拡張子', extensionInvalid: '拡張子は英数字、アンダースコア、ハイフンの 1～10 文字で入力してください。FILE は使用できません。',
  compress: '圧縮', extract: '解凍', archiveCompressTitle: '選択項目を圧縮', archiveExtractTitle: 'ファイルを解凍',
  archiveCompressHint: '選択したファイルとフォルダーを現在のフォルダーで ZIP にまとめます。元データの上限は 512 MB です。',
  archiveExtractHint: 'アーカイブを現在のフォルダーに残し、隣に新しいフォルダーを作成して展開します。フォルダー名は変更できます。',
  archiveName: 'アーカイブ名', archiveFolderName: '展開先フォルダー名',
  archiveSelectionChanged: '選択内容が変更されました。選び直してから圧縮してください。',
  archiveUnsupportedSpace: 'このファイル領域では圧縮・解凍できません。', archiveCrossSpace: '異なる領域をまたいで圧縮することはできません。',
  archiveSameParent: '同じフォルダー内のファイルとフォルダーを選択してください。', archiveInvalidName: 'アーカイブ名を入力してください。', archiveInvalidFolderName: '展開先フォルダー名を入力してください。',
  archiveCreated: '{name} を作成しました', archiveExtracting: '解凍中…',
  archiveFailed: '処理に失敗しました。しばらくしてから再試行してください。',
  downloadFailed: 'ダウンロードに失敗しました。しばらくしてから再試行してください。',
})
Object.assign(filesUi['en-US'], {
  fileNameWithoutExtension: 'File name without extension', fileExtension: 'File extension', extensionInvalid: 'Use 1–10 letters, numbers, underscores, or hyphens. FILE is reserved.',
  compress: 'Compress', extract: 'Extract', archiveCompressTitle: 'Compress selected items', archiveExtractTitle: 'Extract archive',
  archiveCompressHint: 'Selected files and folders will be packed into a ZIP in the current folder. Source content is limited to 512 MB.',
  archiveExtractHint: 'The archive stays here; its contents are extracted into a new folder beside it. You can edit the folder name.',
  archiveName: 'Archive name', archiveFolderName: 'Extraction folder name',
  archiveSelectionChanged: 'The selection changed. Select the items again before compressing.',
  archiveUnsupportedSpace: 'Compression and extraction are not supported in this file space.', archiveCrossSpace: 'Items from different spaces cannot be compressed together.',
  archiveSameParent: 'Select files and folders from the same directory.', archiveInvalidName: 'Enter an archive name.', archiveInvalidFolderName: 'Enter an extraction folder name.',
  archiveCreated: 'Created {name}', archiveExtracting: 'Extracting…',
  archiveFailed: 'The operation failed. Please try again later.',
  downloadFailed: 'Download failed. Please try again later.',
})
export const filesViewUi = {
  'zh-CN': { name: '名称', type: '类型', modifiedAt: '修改日期', deletedAt: '删除时间', remaining: '剩余', size: '大小', sort: '排列', enterFolder: '进入文件夹', collapse: '收起内容', view: '查看内容', folder: '文件夹', days: '{count} 天', fileCount: '{count} 个文件', folderContents: '{files} 个文件 · {folders} 个文件夹', folderCount: '{count} 个文件夹', restoreFolder: '恢复文件夹及其内容', permanentDeleteFolder: '永久删除文件夹及其内容', emptyFolder: '空文件夹', restore: '恢复', permanentDelete: '永久删除', emptyTrash: '回收站为空', emptyTrashTitle: '清空回收站', emptyTrashMessage: '所有文件将被永久删除，无法恢复。', emptyTrashStarting: '正在准备清理…', emptyTrashProgress: '已处理 {done}/{total} 项 · 失败 {failed}', emptyTrashComplete: '回收站已清理，共处理 {count} 项', emptyTrashPartial: '仍有 {failed} 项未清理，可重试清理剩余项目。', emptyTrashFailed: '清空回收站失败，请稍后重试。', deleteFileTitle: '移到回收站', deleteFileMessage: '确认将“{name}”移到回收站？', deleteFolderTitle: '移到回收站', deleteFolderMessage: '确认将文件夹“{name}”及其内容移到回收站？', deleteSelectedTitle: '移到回收站', deleteSelectedMessage: '确认将选中的 {count} 项移到回收站？', permanentDeleteFileTitle: '永久删除文件', permanentDeleteFileMessage: '确认永久删除“{name}”？此操作不可恢复。', permanentDeleteFolderTitle: '永久删除文件夹', permanentDeleteFolderMessage: '确认永久删除文件夹“{name}”及其内容？此操作不可恢复。', permanentDeleteSelectedTitle: '永久删除选中项', permanentDeleteSelectedMessage: '确认永久删除选中的 {count} 项？此操作不可恢复。', confirm: '确认', rename: '重命名', downloadZip: '下载为 ZIP', moveToTrash: '移到回收站', download: '下载', items: '{count} 项', storageUsed: '已用 {used}', storageUsedWithLimit: '已用 {used} / {limit}' },
  'ja-JP': { name: '名前', type: '種類', modifiedAt: '更新日', deletedAt: '削除日時', remaining: '残り', size: 'サイズ', sort: '並べ替え', enterFolder: 'フォルダーを開く', collapse: '内容を閉じる', view: '内容を表示', folder: 'フォルダー', days: '{count} 日', fileCount: '{count} 件', folderContents: 'ファイル {files} 件 · フォルダー {folders} 件', folderCount: 'フォルダー {count} 件', restoreFolder: 'フォルダーと内容を復元', permanentDeleteFolder: 'フォルダーと内容を完全に削除', emptyFolder: '空のフォルダー', restore: '復元', permanentDelete: '完全に削除', emptyTrash: 'ごみ箱は空です', emptyTrashTitle: 'ごみ箱を空にする', emptyTrashMessage: 'すべてのファイルを完全に削除します。元に戻せません。', emptyTrashStarting: '削除を準備しています…', emptyTrashProgress: '{done}/{total} 件を処理 · 失敗 {failed}', emptyTrashComplete: 'ごみ箱を空にしました（{count} 件）', emptyTrashPartial: 'ごみ箱に {failed} 件が残っています。残りの項目は再試行できます。', emptyTrashFailed: 'ごみ箱を空にできませんでした。後でもう一度お試しください。', deleteFileTitle: 'ごみ箱へ移動', deleteFileMessage: '「{name}」をごみ箱へ移動しますか？', deleteFolderTitle: 'ごみ箱へ移動', deleteFolderMessage: 'フォルダー「{name}」と内容をごみ箱へ移動しますか？', deleteSelectedTitle: 'ごみ箱へ移動', deleteSelectedMessage: '選択した {count} 件をごみ箱へ移動しますか？', permanentDeleteFileTitle: 'ファイルを完全に削除', permanentDeleteFileMessage: '「{name}」を完全に削除しますか？元に戻せません。', permanentDeleteFolderTitle: '永久に削除', permanentDeleteFolderMessage: 'フォルダー「{name}」と内容を完全に削除しますか？元に戻せません。', permanentDeleteSelectedTitle: '選択項目を完全に削除', permanentDeleteSelectedMessage: '選択した {count} 件を完全に削除しますか？元に戻せません。', confirm: '確認', rename: '名前を変更', downloadZip: 'ZIP でダウンロード', moveToTrash: 'ごみ箱へ移動', download: 'ダウンロード', items: '{count} 件', storageUsed: '使用済み {used}', storageUsedWithLimit: '使用済み {used} / {limit}' },
  'en-US': { name: 'Name', type: 'Type', modifiedAt: 'Date modified', deletedAt: 'Deleted', remaining: 'Remaining', size: 'Size', sort: 'Sort', enterFolder: 'Open folder', collapse: 'Collapse contents', view: 'View contents', folder: 'Folder', days: '{count} days', fileCount: '{count} files', folderContents: '{files} files · {folders} folders', folderCount: '{count} folders', restoreFolder: 'Restore folder and contents', permanentDeleteFolder: 'Permanently delete folder and contents', emptyFolder: 'Empty folder', restore: 'Restore', permanentDelete: 'Delete permanently', emptyTrash: 'Trash is empty', emptyTrashTitle: 'Empty trash', emptyTrashMessage: 'All files will be permanently deleted and cannot be recovered.', emptyTrashStarting: 'Preparing to empty trash…', emptyTrashProgress: 'Processed {done}/{total} items · failed {failed}', emptyTrashComplete: 'Trash emptied; processed {count} items', emptyTrashPartial: '{failed} items remain in the trash. You can retry to clear them.', emptyTrashFailed: 'Could not empty trash. Please try again.', deleteFileTitle: 'Move to trash', deleteFileMessage: 'Move “{name}” to the trash?', deleteFolderTitle: 'Move to trash', deleteFolderMessage: 'Move folder “{name}” and its contents to the trash?', deleteSelectedTitle: 'Move to trash', deleteSelectedMessage: 'Move the selected {count} items to the trash?', permanentDeleteFileTitle: 'Delete file permanently', permanentDeleteFileMessage: 'Permanently delete “{name}”? This cannot be undone.', permanentDeleteFolderTitle: 'Delete folder permanently', permanentDeleteFolderMessage: 'Permanently delete folder “{name}” and its contents? This cannot be undone.', permanentDeleteSelectedTitle: 'Delete selected items permanently', permanentDeleteSelectedMessage: 'Permanently delete the selected {count} items? This cannot be undone.', confirm: 'Confirm', rename: 'Rename', downloadZip: 'Download as ZIP', moveToTrash: 'Move to trash', download: 'Download', items: '{count} items', storageUsed: '{used} used', storageUsedWithLimit: '{used} used / {limit}' },
} as const

Object.assign(filesViewUi['zh-CN'], { extractTo: '解压' })
Object.assign(filesViewUi['ja-JP'], { extractTo: '解凍' })
Object.assign(filesViewUi['en-US'], { extractTo: 'Extract' })
Object.assign(filesViewUi['zh-CN'], { loadMore: '加载更多', loadingMore: '正在加载更多…', pageLimitReached: '已达到本地保留上限，请缩小目录范围后继续浏览。' })
Object.assign(filesViewUi['ja-JP'], { loadMore: 'さらに読み込む', loadingMore: 'さらに読み込み中…', pageLimitReached: 'ローカル保持上限に達しました。範囲を絞ってください。' })
Object.assign(filesViewUi['en-US'], { loadMore: 'Load more', loadingMore: 'Loading more…', pageLimitReached: 'The local browsing limit is reached. Narrow the directory to continue.' })

export const workspaceUi = {
  'zh-CN': { workspaceDirectories: '工作区', workspaceDirectoriesHint: '位于文件库根目录的独立工作空间，默认工作区不可删除。', createWorkspace: '新建工作区', createWorkspaceHint: '工作区会直接创建在文件库根目录，并作为沙盒的独立目录。', workspaceNamePlaceholder: '工作区名称', defaultWorkspace: '默认', workspaceFileUnit: '文件', workspaceFolderUnit: '文件夹', loadingWorkspaces: '正在加载工作区…', noWorkspaces: '暂无工作区', workspaceLoadFailed: '工作区加载失败', workspaceCreateFailed: '工作区创建失败', renameWorkspace: '重命名工作区', workspaceRenameFailed: '工作区重命名失败', workspaceDeleteFailed: '工作区删除失败', deleteWorkspaceTitle: '删除工作区', deleteWorkspaceMessage: '确认删除「{name}」？\n将删除其中 {files} 个文件、{folders} 个文件夹，并解除 {sessions} 个会话和 {tasks} 个定时任务的绑定。', deleteWorkspace: '删除工作区' },
  'ja-JP': { workspaceDirectories: 'Workspace', workspaceDirectoriesHint: 'ファイル庫ルートの独立した作業空間です。既定の Workspace は削除できません。', createWorkspace: 'Workspace を作成', createWorkspaceHint: 'ファイル庫ルートに独立した Workspace を作成します。', workspaceNamePlaceholder: 'Workspace 名', defaultWorkspace: '既定', workspaceFileUnit: 'ファイル', workspaceFolderUnit: 'フォルダー', loadingWorkspaces: 'Workspace を読み込み中…', noWorkspaces: 'Workspace はありません', workspaceLoadFailed: 'Workspace の読み込みに失敗しました', workspaceCreateFailed: 'Workspace の作成に失敗しました', renameWorkspace: 'Workspace 名を変更', workspaceRenameFailed: 'Workspace 名の変更に失敗しました', workspaceDeleteFailed: 'Workspace の削除に失敗しました', deleteWorkspaceTitle: 'Workspace を削除', deleteWorkspaceMessage: '「{name}」を削除しますか？\nファイル {files} 件、フォルダー {folders} 件を削除し、セッション {sessions} 件とタスク {tasks} 件の関連付けを解除します。', deleteWorkspace: 'Workspace を削除' },
  'en-US': { workspaceDirectories: 'Workspace', workspaceDirectoriesHint: 'Independent workspaces at the file-library root. The default Workspace cannot be deleted.', createWorkspace: 'New Workspace', createWorkspaceHint: 'Create an independent Workspace at the file-library root.', workspaceNamePlaceholder: 'Workspace name', defaultWorkspace: 'Default', workspaceFileUnit: 'files', workspaceFolderUnit: 'folders', loadingWorkspaces: 'Loading Workspaces…', noWorkspaces: 'No Workspaces', workspaceLoadFailed: 'Failed to load Workspaces', workspaceCreateFailed: 'Failed to create Workspace', renameWorkspace: 'Rename Workspace', workspaceRenameFailed: 'Failed to rename Workspace', workspaceDeleteFailed: 'Failed to delete Workspace', deleteWorkspaceTitle: 'Delete Workspace', deleteWorkspaceMessage: 'Delete “{name}”?\nThis removes {files} files and {folders} folders, and unbinds {sessions} sessions and {tasks} scheduled tasks.', deleteWorkspace: 'Delete Workspace' },
} as const

Object.assign(filesUi['zh-CN'], {
  revealDesktopFileNative: '请在咕咕桌面应用中打开系统文件管理器。', relinkDesktopWorkspaceNative: '请在咕咕桌面应用中重新定位工作区。',
  addDesktopFile: '添加文件',
  dragDesktopFileFailed: '无法拖出文件',
  workspaceDisconnected: '工作区暂不可用', workspaceReconnectHint: '如果 Finder 的连接窗口仍打开，请先完成或取消连接，再重试。也可以在 Finder 中挂载共享目录。', workspaceReconnect: '重新连接',
  localWorkspaceType: "本地文件夹", managedWorkspaceType: "沙盒目录", chooseWorkspaceFolder: "选择文件夹", localWorkspaceHint: "选择设备上的文件夹，将其添加到文件库。",
  addDesktopWorkspace: '添加工作区', addDesktopWorkspaceNative: '请在咕咕桌面应用中选择文件夹并添加工作区。', revealDesktopFile: '在系统中显示', revealPreviewFolder: '打开所在文件夹', relinkDesktopWorkspace: '重新定位',
  unbindDesktopWorkspace: '解除绑定', unbindDesktopWorkspaceMessage: '解除「{name}」的绑定？原目录和文件将保留。',
  saveDesktopWorkspaceName: '保存', desktopNoProjectFolders: '暂无项目文件夹',
})
Object.assign(filesUi['ja-JP'], {
  revealDesktopFileNative: 'GUGU デスクトップアプリでファイルマネージャーを開いてください。', relinkDesktopWorkspaceNative: 'GUGU デスクトップアプリでワークスペースの場所を再設定してください。',
  addDesktopFile: 'ファイルを追加',
  dragDesktopFileFailed: 'ファイルをドラッグできません',
  workspaceDisconnected: 'ワークスペースを利用できません', workspaceReconnectHint: 'Finder の接続画面が開いている場合は、接続を完了するかキャンセルしてから再試行してください。Finder から共有フォルダーをマウントすることもできます。', workspaceReconnect: '再接続',
  localWorkspaceType: "ローカルフォルダー", managedWorkspaceType: "サンドボックス", chooseWorkspaceFolder: "フォルダーを選択", localWorkspaceHint: "デバイスのフォルダーをファイル庫に追加します。",
  addDesktopWorkspace: 'ワークスペースを追加', addDesktopWorkspaceNative: 'GUGU デスクトップアプリでフォルダーを選び、ワークスペースを追加してください。', revealDesktopFile: 'システムで表示', revealPreviewFolder: 'ファイルの場所を開く', relinkDesktopWorkspace: '場所を再設定',
  unbindDesktopWorkspace: '関連付けを解除', unbindDesktopWorkspaceMessage: '「{name}」の関連付けを解除しますか？元のフォルダとファイルは保持されます。',
  saveDesktopWorkspaceName: '保存', desktopNoProjectFolders: 'プロジェクトフォルダはありません',
})
Object.assign(filesUi['en-US'], {
  revealDesktopFileNative: 'Open GUGU Desktop to show the folder in your file manager.', relinkDesktopWorkspaceNative: 'Open GUGU Desktop to relocate the workspace.',
  addDesktopFile: 'Add files',
  dragDesktopFileFailed: 'Could not drag file out',
  workspaceDisconnected: 'Workspace unavailable', workspaceReconnectHint: 'If the Finder connection prompt is open, finish or cancel it before retrying. You can also mount the shared folder in Finder.', workspaceReconnect: 'Reconnect',
  localWorkspaceType: "Local folder", managedWorkspaceType: "Sandbox directory", chooseWorkspaceFolder: "Choose folder", localWorkspaceHint: "Choose a folder on this device to add it to the file library.",
  addDesktopWorkspace: 'Add workspace', addDesktopWorkspaceNative: 'Open the GUGU desktop app to choose a folder and add a workspace.', revealDesktopFile: 'Show in file manager', revealPreviewFolder: 'Open containing folder', relinkDesktopWorkspace: 'Relocate',
  unbindDesktopWorkspace: 'Unbind workspace', unbindDesktopWorkspaceMessage: 'Unbind “{name}”? The original folder and files will be kept.',
  saveDesktopWorkspaceName: 'Save', desktopNoProjectFolders: 'No project folders',
})

Object.assign(filesUi['zh-CN'], {
  workEnvironment: '工作环境', desktopFileOpenPreference: '文件打开方式',
  desktopFileSettings: '文件', preferGuguPreview: '优先使用咕咕预览',
  openFile: '打开', previewInGugu: '在咕咕中预览', openInSystem: '使用系统默认应用打开',
  desktopPreviewUnsupported: '咕咕暂不支持预览此文件格式。',
})
Object.assign(filesUi['en-US'], {
  workEnvironment: 'Work environment', desktopFileOpenPreference: 'File opening method',
  desktopFileSettings: 'Files', preferGuguPreview: 'Prefer GUGU preview',
  openFile: 'Open', previewInGugu: 'Preview in GUGU', openInSystem: 'Open in default app',
  desktopPreviewUnsupported: 'GUGU cannot preview this file format yet.',
})
Object.assign(filesUi['ja-JP'], {
  workEnvironment: '作業環境', desktopFileOpenPreference: 'ファイルの開き方',
  desktopFileSettings: 'ファイル', preferGuguPreview: 'GUGU のプレビューを優先',
  openFile: '開く', previewInGugu: 'GUGU でプレビュー', openInSystem: '既定のアプリで開く',
  desktopPreviewUnsupported: 'このファイル形式は GUGU でプレビューできません。',
})

export const fileMessages = {
  'zh-CN': {
    files: {
      all: '全部文件',
      pasteHere: '粘贴到此处',
      back: '后退',
      forward: '前进',
      deleteWorkspaceTitle: '删除文件夹工作区',
      deleteWorkspaceMessage: '确认删除文件夹「{name}」的工作区？\n不会删除文件夹或其中的文件。',
      deleteWorkspace: '删除工作区',
      workspace: '工作区',
      workspaceDeleted: '已删除文件夹「{name}」的工作区',
      workspaceCreated: '已创建工作区「{name}」',
      workspaceCreateFailed: '创建工作区失败，请稍后重试',
      file: '文件',
      folder: '文件夹',
      info: '文件信息',
      name: '文件名',
      format: '格式',
      size: '大小',
      createdAt: '创建时间',
      project: '所属项目',
      folderLocation: '所在文件夹',
      stage: '阶段',
      loading: '加载中…',
      converting: '正在转换文档…',
      legacyOfficeHint: '旧版 .doc / .ppt 格式暂不支持在线预览，请下载后查看，或另存为 .docx / .pptx。',
      officeRenderFailed: '文档内容渲染失败，请下载后查看。',
      loadFailed: '无法加载文件：{message}',
    },
  },
  'ja-JP': {
    files: {
      all: 'すべてのファイル',
      pasteHere: 'ここに貼り付け',
      back: '戻る',
      forward: '進む',
      deleteWorkspaceTitle: 'フォルダーのワークスペースを削除',
      deleteWorkspaceMessage: 'フォルダー「{name}」のワークスペースを削除しますか？\nフォルダーやファイルは削除されません。',
      deleteWorkspace: 'ワークスペースを削除',
      workspace: 'ワークスペース',
      workspaceDeleted: 'フォルダー「{name}」のワークスペースを削除しました',
      workspaceCreated: 'フォルダー「{name}」のワークスペースを作成しました',
      workspaceCreateFailed: 'ワークスペースの作成に失敗しました。後でもう一度お試しください',
      file: 'ファイル',
      folder: 'フォルダー',
      info: 'ファイル情報',
      name: 'ファイル名',
      format: '形式',
      size: 'サイズ',
      createdAt: '作成日時',
      project: '所属プロジェクト',
      folderLocation: 'フォルダー',
      stage: 'フェーズ',
      loading: '読み込み中…',
      converting: 'ドキュメントを変換中…',
      legacyOfficeHint: '旧形式の .doc / .ppt はオンラインプレビューに対応していません。ダウンロードするか、.docx / .pptx として保存してください。',
      officeRenderFailed: 'ドキュメントの描画に失敗しました。ダウンロードしてご確認ください。',
      loadFailed: 'ファイルを読み込めません：{message}',
    },
  },
  'en-US': {
    files: {
      all: 'All files',
      pasteHere: 'Paste here',
      back: 'Back',
      forward: 'Forward',
      deleteWorkspaceTitle: 'Delete folder workspace',
      deleteWorkspaceMessage: 'Delete the workspace for folder “{name}”?\nThe folder and its files will not be deleted.',
      deleteWorkspace: 'Delete workspace',
      workspace: 'Workspace',
      workspaceDeleted: 'Deleted workspace for folder “{name}”',
      workspaceCreated: 'Created workspace for folder “{name}”',
      workspaceCreateFailed: 'Failed to create workspace. Please try again later.',
      file: 'File',
      folder: 'Folder',
      info: 'File information',
      name: 'File name',
      format: 'Format',
      size: 'Size',
      createdAt: 'Created',
      project: 'Project',
      folderLocation: 'Folder',
      stage: 'Stage',
      loading: 'Loading…',
      converting: 'Converting document…',
      legacyOfficeHint: 'Legacy .doc / .ppt files are not previewable in-browser. Download the file or resave it as .docx / .pptx.',
      officeRenderFailed: 'Failed to render the document. Please download it to view.',
      loadFailed: 'Unable to load file: {message}',
    },
  },
} as const
