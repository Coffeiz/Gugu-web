export const windowsMenuIds = ['file', 'edit', 'go', 'window', 'help'] as const

const labels = {
  application: ["咕咕","Gugu","Gugu"],
  file: ["文件","File","ファイル"],
  edit: ["编辑","Edit","編集"],
  go: ["前往","Go","移動"],
  window: ["窗口","Window","ウインドウ"],
  help: ["帮助","Help","ヘルプ"],
  menu: ["应用菜单","Application menu","アプリケーションメニュー"],
  maximize: ["最大化或还原","Maximize or restore","最大化または元に戻す"],
  undo: ["撤销","Undo","取り消す"],
  redo: ["重做","Redo","やり直す"],
  cut: ["剪切","Cut","カット"],
  copy: ["复制","Copy","コピー"],
  paste: ["粘贴","Paste","ペースト"],
  selectAll: ["全选","Select All","すべて選択"],
  linkError: ["无法打开链接","Could not open the link","リンクを開けませんでした"],
  update: ["检查更新","Check for Updates","アップデートを確認"],
  quitApp: ["退出咕咕","Quit Gugu","Gugu を終了"],
  quit: ["退出","Quit","終了"],
  newProject: ["新建项目","New Project","新規プロジェクト"],
  newNote: ["新建笔记","New Note","新規ノート"],
  settings: ["设置…","Settings…","設定…"],
  search: ["全局搜索","Search Everywhere","全体を検索"],
  projects: ["项目","Projects","プロジェクト"],
  calendar: ["日历","Calendar","カレンダー"],
  notes: ["笔记","Notes","ノート"],
  canvases: ["画布","Canvases","キャンバス"],
  files: ["文件库","Files","ファイルライブラリ"],
  minimize: ["最小化","Minimize","最小化"],
  fullscreen: ["切换全屏","Toggle Full Screen","フルスクリーンを切り替え"],
  about: ["关于咕咕","About Gugu","Gugu について"],
  hide: ["隐藏咕咕","Hide Gugu","Gugu を隠す"],
  close: ["关闭当前窗口","Close Window","ウインドウを閉じる"],
  front: ["全部置于顶层","Bring All to Front","すべてを手前に移動"],
  shortcuts: ["快捷键速查","Keyboard Shortcuts","キーボードショートカット"],
  shortcutTitle: ["咕咕快捷键","Gugu keyboard shortcuts","Gugu のキーボードショートカット"],
  selectionShortcuts: ["⌘ 点击逐项选择　　⇧ 点击选择范围","⌘‑click to select individual items　　⇧‑click to select a range","⌘ クリックで個別選択　　⇧ クリックで範囲選択"],
  docs: ["使用文档","Documentation","ドキュメント"],
  feedback: ["问题反馈","Report an Issue","問題を報告"],
  open: ["打开咕咕","Open Gugu","Gugu を開く"],
  quickNote: ["快速记笔记","Quick Note","クイックノート"],
} as const

export function desktopMenuLocale(locale: string | null | undefined): 'ja' | 'zh' | 'en' {
  const language = locale?.split('-')[0]?.toLowerCase()
  return language === 'ja' ? 'ja' : language === 'zh' ? 'zh' : 'en'
}

export function desktopMenuLabel(locale: string | null | undefined, key: keyof typeof labels): string {
  const language = desktopMenuLocale(locale)
  return labels[key][language === 'zh' ? 0 : language === 'en' ? 1 : 2]
}
