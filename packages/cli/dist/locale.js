import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const translations = {
    "列出记录": ["List records", "レコードを一覧表示"],
    "新建记录": ["Create a record", "レコードを作成"],
    "修改指定记录": ["Update a record", "レコードを更新"],
    "删除指定记录": ["Delete a record", "レコードを削除"],
    "项目": ["Projects", "プロジェクト"],
    "日程": ["Calendar", "予定"],
    "笔记": ["Notes", "ノート"],
    "画布": ["Canvases", "キャンバス"],
    "定时任务": ["Scheduled tasks", "定期タスク"],
    "移入回收站": ["Move to trash", "ゴミ箱に移動"],
    "读取项目详情": ["Show project details", "プロジェクトの詳細を表示"],
    "从回收站恢复项目": ["Restore a project from trash", "プロジェクトをゴミ箱から復元"],
    "列出画布节点": ["List canvas nodes", "キャンバスのノードを一覧表示"],
    "列出画布连线": ["List canvas connections", "キャンバスの接続を一覧表示"],
    "读取任务详情": ["Show task details", "タスクの詳細を表示"],
    "咕咕 Desktop 命令行": ["Gugu Desktop CLI", "Gugu Desktop コマンドライン"],
    "用法": ["Usage", "使い方"],
    "示例": ["Example", "例"],
    "<命令> [参数]": ["<command> [options]", "<コマンド> [オプション]"],
    "用法  gugu <对象> <命令> [参数]": ["Usage  gugu <object> <command> [options]", "使い方  gugu <対象> <コマンド> [オプション]"],
    "使用 gugu <对象> --help 查看命令。": ["Use gugu <object> --help to list commands.", "gugu <対象> --help でコマンド一覧を表示します。"],
    "使用 gugu <对象> <命令> --help 查看参数和示例。": ["Use gugu <object> <command> --help for options and examples.", "gugu <対象> <コマンド> --help でオプションと例を表示します。"],
    "安装版请先启动咕咕 Desktop。命令结果默认输出 JSON，也接受 --json。": ["Start Gugu Desktop before running commands. Results are JSON by default. --json is also accepted.", "コマンドを実行する前に Gugu Desktop を起動してください。結果は標準で JSON 形式です。--json も指定できます。"],
    "退出码  0 成功 / 1 请求失败 / 2 参数或配置错误 / 3 写入结果未确认": ["Exit codes  0 success / 1 request failed / 2 invalid arguments or configuration / 3 write outcome unknown", "終了コード  0 成功 / 1 リクエスト失敗 / 2 引数または設定エラー / 3 書き込み結果が不明"],
    "未知对象或命令，请查看 gugu --help": ["Unknown object or command. See gugu --help.", "不明な対象またはコマンドです。gugu --help を参照してください。"],
    "{object}命令": ["{object} commands", "{object}のコマンド"],
    "使用 gugu {object} <命令> --help 查看参数和示例。": ["Use gugu {object} <command> --help for options and examples.", "gugu {object} <コマンド> --help でオプションと例を表示します。"],
    "name 为项目名称。": ["name is the project name.", "name はプロジェクト名です。"],
    "name 可用于重命名。": ["Set name to rename the project.", "name でプロジェクト名を変更できます。"],
    "title 为标题，date 使用 YYYY-MM-DD。": ["Set title and use YYYY-MM-DD for date.", "title はタイトルです。date は YYYY-MM-DD 形式で指定します。"],
    "可修改 title、date 等日程字段。": ["Update calendar fields such as title and date.", "title や date などの予定フィールドを更新できます。"],
    "contentMd 为 Markdown 正文，可附 title。": ["Set contentMd to the Markdown body and optionally set title.", "contentMd に Markdown 本文を指定します。title は任意です。"],
    "contentMd 为 Markdown 正文，也可修改 title 或 color。": ["Set contentMd to the Markdown body. You can also update title or color.", "contentMd は Markdown 本文です。title や color も更新できます。"],
    "title 为画布标题。": ["title is the canvas title.", "title はキャンバスのタイトルです。"],
    "可传 title 或 data 对象。": ["Pass title or a data object.", "title または data オブジェクトを指定できます。"],
    "schedule_kind 支持 cron、interval 和 once，分别搭配 cron、interval_minutes 或 start_at。": ["Use schedule_kind cron, interval, or once with cron, interval_minutes, or start_at, respectively.", "schedule_kind には cron、interval、once を指定できます。それぞれ cron、interval_minutes、start_at と組み合わせます。"],
    "传入要修改的字段，例如 name。": ["Pass the fields to update, such as name.", "name など、更新するフィールドを指定します。"],
    "  ID            正整数。先用 list 查询对象 ID。": ["  ID            Positive integer. Use list to find IDs.", "  ID            正の整数です。list で ID を確認してください。"],
    "  --fields JSON 必填。传入一个 JSON 对象，示例展示常用字段。": ["  --fields JSON Required JSON object. See the example for common fields.", "  --fields JSON 必須の JSON オブジェクトです。よく使うフィールドは例を参照してください。"],
    "  --yes         显式确认删除。": ["  --yes         Confirm deletion.", "  --yes         削除を確認します。"],
    "  --archived    查看归档项目。": ["  --archived    Show archived projects.", "  --archived    アーカイブ済みのプロジェクトを表示します。"],
    "  --deleted     查看回收站。": ["  --deleted     Show projects in the trash.", "  --deleted     ゴミ箱のプロジェクトを表示します。"],
    "  --offset N    用上页返回的 nextOffset 继续查询。": ["  --offset N    Continue with nextOffset from the previous page.", "  --offset N    前のページの nextOffset から取得を続けます。"],
    "  version       填入刚查询到的当前版本号。": ["  version       Use the current version returned by the latest read.", "  version       最新の取得結果に含まれる現在のバージョンを指定します。"],
    "用 gugu <对象> <命令> --help 查看帮助": ["Use gugu <object> <command> --help for help.", "gugu <対象> <コマンド> --help でヘルプを表示します。"],
    "未知命令，请查看 gugu --help": ["Unknown command. See gugu --help.", "不明なコマンドです。gugu --help を参照してください。"],
    "项目 ID 或位置参数无效": ["Invalid ID or positional arguments.", "ID または位置引数が無効です。"],
    "归档和回收站筛选只能在列表中单独使用": ["Use either --archived or --deleted with project list.", "project list では --archived と --deleted のいずれか一方を指定してください。"],
    "移入回收站需要显式传入 --yes": ["Pass --yes to confirm deletion.", "削除を確認するには --yes を指定してください。"],
    "请按命令要求传入 --fields JSON": ["Follow the command help for --fields JSON.", "コマンドのヘルプに従って --fields JSON を指定してください。"],
    "--fields 需要有效的 JSON 对象": ["--fields requires a valid JSON object.", "--fields には有効な JSON オブジェクトが必要です。"],
    "--fields 需要 JSON 对象": ["--fields requires a JSON object.", "--fields には JSON オブジェクトが必要です。"],
    "请先启动咕咕 Desktop": ["Start Gugu Desktop first.", "先に Gugu Desktop を起動してください。"],
    "--offset 仅用于 Desktop 项目列表，必须为非负整数": ["--offset requires a non-negative integer and is only valid for project list.", "--offset は project list 専用です。0 以上の整数を指定してください。"],
    "服务地址或命令参数无效": ["Invalid service address or command arguments.", "サービスのアドレスまたはコマンド引数が無効です。"],
    "服务地址或访问令牌无效": ["Invalid service address or access token.", "サービスのアドレスまたはアクセストークンが無効です。"],
    "桌面请求返回 HTTP {status}": ["Desktop request returned HTTP {status}.", "デスクトップへのリクエストが HTTP {status} を返しました。"],
    "无法读取请求结果": ["Could not read the request result.", "リクエストの結果を取得できませんでした。"],
    "写入结果未确认，请先查询状态": ["The write outcome is unknown. Check the current state before retrying.", "書き込み結果が不明です。再試行する前に現在の状態を確認してください。"],
    "示例项目": ["Example project", "サンプルプロジェクト"],
    "新项目名称": ["Renamed project", "新しいプロジェクト名"],
    "项目例会": ["Project meeting", "プロジェクト会議"],
    "项目复盘": ["Project review", "プロジェクトの振り返り"],
    "# 示例笔记": ["# Example note", "# サンプルノート"],
    "更新后的正文": ["Updated note", "更新した本文"],
    "示例画布": ["Example canvas", "サンプルキャンバス"],
    "新画布标题": ["Renamed canvas", "新しいキャンバス名"],
    "每日提醒": ["Daily reminder", "毎日のリマインダー"],
    "整理今日待办": ["Review today’s tasks", "今日のタスクを整理"],
    "工作提醒": ["Work reminder", "仕事のリマインダー"],
};
export function cliTranslator(connectionFile, systemLocale = Intl.DateTimeFormat().resolvedOptions().locale) {
    let locale = systemLocale;
    if (connectionFile) {
        try {
            const saved = readFileSync(join(dirname(connectionFile), 'cli-language'), 'utf8').trim();
            if (saved === 'zh' || saved === 'en' || saved === 'ja')
                locale = saved;
        }
        catch { /* 独立 CLI 或旧版宿主没有语言文件时使用系统语言。 */ }
    }
    const language = locale.split(/[-_]/u)[0]?.toLowerCase();
    return (text, values) => {
        const message = language === 'zh' ? text : translations[text][language === 'ja' ? 1 : 0];
        return values ? message.replace(/\{(\w+)\}/gu, (match, key) => String(values[key] ?? match)) : message;
    };
}
