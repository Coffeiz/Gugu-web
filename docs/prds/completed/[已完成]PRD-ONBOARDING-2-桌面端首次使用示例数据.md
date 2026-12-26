# PRD-ONBOARDING-2：桌面端首次使用示例数据

> 状态：桌面端初版已接入，待体验验收
> 创建：2026-12-13
> 最近更新：2026-12-15
> 关联模块：`apps/desktop`、`packages/core/src/onboarding`、`packages/core/src/mind`
> 背景参考：[新用户配置引导](%5B已完成%5DPRD-ONBOARDING-1-新用户配置引导.md)、[现行 WebHost 引导边界](../../testing/node-onboarding-core.md)

## 0. 实际状态

| 能力/结果 | 状态 | 说明 |
|---|---|---|
| 内容与范围 | ✅ 已完成 | 确定一套工作空间整理计划，附中、日、英完整文案 |
| 桌面端首次创建与关联 | ✅ 已接入 | 仅本机新库标记，完成或跳过引导时按当前语言创建 |
| 三语界面与数据验收 | 部分完成 | 临时 SQLite 三语回归、桌面 IPC 重启与界面交互通过，待实机核对富文本与跳转 |

## 1. 背景与目标

用户第一次打开桌面端，能从一份可继续使用的计划开始，勾选项目待办，在日历查看今天的安排，在笔记里点击引用返回项目。两篇短笔记分别介绍咕咕和编辑器。无需配置模型、授予文件权限或联网即可浏览和编辑。

仅在本地数据库新增 **1 个项目、3 个阶段、9 条项目待办、1 个全天活动、2 篇笔记**。笔记里的三个复选项只属于正文。所有示例都可自由修改和删除。没有额外的样例选择页、清除按钮或重新播种入口。

## 2. 功能需求

### FR-ONBOARDING-201：首次使用与语言

仅桌面端全新本地资料库的首次初始化有资格。确认未选择导入或恢复、完成语言选择后，在首次读取工作台数据前写入。若沿用系统语言，使用桌面端最终生效的界面语言。按当前本地用户隔离，支持 `zh-CN`、`ja-JP`、`en-US`。

已使用的资料库、旧版升级、导入、恢复、重新登录、重置引导、手动清空数据、切换语言都不触发播种。不能单凭项目数量为零或缺少新版本标记判定首次使用。用户切换语言后，已有标题、正文和引用保持原样。

WebHost、SaaS 注册和管理后台不创建这些数据。禁止创建项目目录、示例文件、工作区、联系人、画布、定时任务、聊天消息或 AI 请求。不申请系统权限，不推送通知，不主动导出到外部日历。

### FR-ONBOARDING-202：项目与阶段

项目为「进行中」，采用青绿色（`teal`）、两星、开始日期为用户本地今天、无截止日期。首阶段为当前阶段。仅第一条项目待办完成，进度交由现有项目规则计算。阶段和待办按表顺序排列。

| 项目内容 | 简体中文 | 日本語 | English |
|---|---|---|---|
| 项目名 | 整理我的工作空间 | ワークスペースを整える | Organize my workspace |
| **阶段 1** | **整理手头的事情** | **やることを整理する** | **Organize my tasks** |
| 1.1 已完成 | 建立第一个项目 | 最初のプロジェクトを作る | Create my first project |
| 1.2 | 列出最近需要完成的事情 | 近いうちにやることを書き出す | List what needs to get done soon |
| 1.3 | 把重要日期放进日历 | 大切な予定をカレンダーに入れる | Add important dates to the calendar |
| **阶段 2** | **让资料各归其位** | **ファイルを整理する** | **Put files in order** |
| 2.1 | 整理下载文件夹 | ダウンロードフォルダを整理する | Organize my downloads |
| 2.2 | 把相关资料放进项目文件 | 関連資料をプロジェクトにまとめる | Add related files to the project |
| 2.3 | 添加常用的本地工作区 | よく使うローカルフォルダをワークスペースに追加する | Add a local folder as a workspace |
| **阶段 3** | **留住想法和灵感** | **アイデアを残す** | **Capture my ideas** |
| 3.1 | 写下一个最近的想法 | 最近のアイデアを書き留める | Write down a recent idea |
| 3.2 | 用画布整理零散的灵感 | キャンバスでアイデアを整理する | Organize ideas on the canvas |
| 3.3 | 和咕咕一起回顾项目进度 | GUGUとプロジェクトの進捗を振り返る | Review project progress with GUGU |

### FR-ONBOARDING-203：唯一日程

取与项目开始日期相同的本地自然日。类型为活动，全天，起止时刻留空，关联本次创建的项目。无重复、无提醒，不再生成次日或一周后的安排。描述两段之间保留空行。

| 字段 | 简体中文 | 日本語 | English |
|---|---|---|---|
| 标题 | 整理近期计划 | 直近の予定を整理する | Review upcoming plans |
| 第一段 | 看看最近有哪些事情需要处理，把重要的事情整理成项目，把有明确时间的安排放进日历。 | 近いうちにやることを確認し、大切なものはプロジェクトに、日時が決まっているものはカレンダーに追加しよう。 | Review what needs to get done. Turn important goals into projects and add time-specific plans to the calendar. |
| 第二段 | 不用一次安排好所有事情，先从最重要的三件开始。 | 一度に全部決めなくても大丈夫。まずは大切なことを3つだけ。 | You don’t have to plan everything at once. Start with the three things that matter most. |

### FR-ONBOARDING-204：欢迎笔记

鼠尾草绿。首次进入笔记页时排在前面并默认展示，后续遵循正常排序和选择规则。标题单独存储。以下及下一节代码块是正文样稿，花括号代表真实引用插入点，不显示给用户。

**简体中文 · 你好，我是咕咕**

~~~markdown
嗨，初次见面呀！

我是**咕咕**，你的 AI 工作助手。

正在推进的项目、明天的会议、散落在各处的文件，还有那些突然冒出来的想法，以后都可以放到这里。

## 从这里开始

我给你准备了一个小项目：

📋 {{project}}

你可以试着完成里面的待办，也可以把它改成自己的计划。

## 你可以这样问我

> 帮我看看最近有什么事情还没完成。

> 把我今天的笔记整理成一份待办清单。

> 根据我的项目和日历，帮我安排接下来的一周。

点击右下角的咕咕，就可以开始我们的第一次对话。

---

*这里的示例内容都可以自由修改或删除。*

这是你的工作空间，我只是提前帮你收拾了一下。

—— 咕咕
~~~

**日本語 · はじめまして、GUGUです**

~~~markdown
はじめまして！

仕事をお手伝いする AI アシスタントの **GUGU** です。

進行中のプロジェクト、明日の会議、あちこちにあるファイル、ふと思いついたアイデア。ここにまとめておけます。

## ここから始めよう

小さなプロジェクトを用意しました。

📋 {{project}}

タスクをひとつ終わらせてみたり、自分の予定に合わせて書き換えたりしてみてください。

## こんなふうに聞いてみてください

> 最近のタスクで、まだ終わっていないものを教えて。

> 今日のノートから、やることリストを作って。

> プロジェクトとカレンダーを見て、これから1週間の予定を立てて。

右下のGUGUをクリックして、気軽に話しかけてくださいね。

---

*サンプルは自由に編集・削除できます。*

ここはあなたのための場所です。使い始めやすいように、少しだけ整えておきました。

—— GUGU
~~~

**English · Hi, I’m GUGU**

~~~markdown
Nice to meet you!

I’m **GUGU**, your AI assistant.

Keep your projects, tomorrow’s meetings, scattered files, and unexpected ideas together here.

## Start here

I’ve put together a small project for you.

📋 {{project}}

Try checking off a task or changing the plan to fit your week.

## Things to ask me

> Which of my recent tasks are still open?

> Turn today’s notes into a checklist.

> Help me plan the week ahead using my projects and calendar.

Click GUGU in the bottom-right corner to start a conversation.

---

*Feel free to edit or delete any of the examples.*

This is your space. I’ve just made it a little easier to get started.

— GUGU
~~~

### FR-ONBOARDING-205：工作空间笔记

琥珀色。项目和活动引用各占一行。复选项可以独立勾选，表格和列表均能直接编辑。行内的 `@` 和 `git status` 只是示例，不自动打开选择器或执行命令。

**简体中文 · 我的工作空间**

~~~markdown
## 最近的计划

📋 {{project}}

📅 {{event}}

在新的一行输入 `@`，就可以引用项目、文件、日程等内容。试着点击上面的引用吧。

## 今天的待办

- [x] 打开一张笔记
- [ ] 整理最近收藏的资料
- [x] 写下今天最重要的三件事

## 我的资料放在哪里？

| 内容 | 存放位置 |
|---|---|
| 常用文档 | 个人文件 |
| 工作资料 | 项目文件 |
| 本地目录 | 工作区 |
| 临时想法 | 笔记 |
| 思维导图 | 画布 |

## 一些零散的想法

1. 整理一份常用资源清单
2. 学习一个新的工具
3. 把最近的灵感画成思维导图

## 试试不同的文字样式

**重要的事情**、*一闪而过的灵感*、~~已经取消的计划~~，还有常用命令 `git status`。

> 不需要等到想法足够完整才记录。
>
> 先写下来，剩下的可以慢慢整理。

---

## 轮到你了

在这里写下你的第一个想法……
~~~

**日本語 · 自分のワークスペース**

~~~markdown
## これからの予定

📋 {{project}}

📅 {{event}}

行の先頭で `@` を入力すると、プロジェクトやファイル、予定などを参照できます。上の項目をクリックしてみましょう。

## 今日やること

- [x] ノートを開く
- [ ] 最近保存した資料を整理する
- [ ] 今日いちばん大切なことを3つ書く

## 資料はどこに置く？

| 内容 | 保存先 |
|---|---|
| よく使う文書 | 個人ファイル |
| 仕事の資料 | プロジェクトファイル |
| ローカルフォルダ | ワークスペース |
| 思いつき | ノート |
| マインドマップ | キャンバス |

## アイデアのメモ

1. よく使う資料の一覧を作る
2. 新しいツールを使ってみる
3. 最近のアイデアをマインドマップにする

## 文字のスタイルを試そう

**大切なこと**、*ふと浮かんだアイデア*、~~取りやめた予定~~、よく使うコマンド `git status`。

> アイデアがまとまるまで待たなくても大丈夫。
>
> まずは書き留めて、あとでゆっくり整理しよう。

---

## 今度はあなたの番です

最初のアイデアをここに書いてみましょう……
~~~

**English · My workspace**

~~~markdown
## Coming up

📋 {{project}}

📅 {{event}}

Type `@` on a new line to reference projects, files, or events. Try opening the references above.

## Today’s tasks

- [x] Open a note
- [ ] Organize recently saved resources
- [ ] Write down today’s three priorities

## Where do things go?

| Item | Where to keep it |
|---|---|
| Frequently used documents | Personal files |
| Work materials | Project files |
| Local folders | Workspaces |
| Quick ideas | Notes |
| Mind maps | Canvas |

## A few ideas

1. Make a list of useful resources
2. Learn a new tool
3. Turn recent ideas into a mind map

## Try different text styles

**A priority**, *a passing thought*, ~~a canceled plan~~, and a handy command like `git status`.

> You don’t need a fully formed idea to write it down.
>
> Capture it now and organize it later.

---

## Your turn

Write your first idea here…
~~~

## 3. 技术方案

桌面 Core 首次创建本机库时在 `core_runtime_meta` 写入 `desktop_examples_v1` 待处理标记。首次引导完成或选择「稍后再说」时，引导状态和示例在同一事务提交，标记保存四条记录的 ID。导入业务归档时同事务取消待处理资格，预检回滚不消耗资格。

### 开发面板

桌面 Dev 面板的引导区提供「播种示例」和「清理示例」。仅本机开发资料库允许手动操作，宿主和 Core 校验运行范围。按当前界面语言手动播种，已有批次时阻止重复写入。清理前确认，取消不写库。仅软删除该批次未修改的记录，保留有提醒的活动及仍关联活动或画布的项目。清理后可以再次手动播种，重开引导不会自动补种。

```text
apps/
├── desktop/src/main/             【修改】提供可信本地身份、首次初始化事实、语言与日期
├── ui/src/desktop/               【修改】衔接语言确认、首次加载和开发面板
└── web-host/                     【不改】保持注册零示例数据
packages/core/
├── src/onboarding/               【新增】本地播种计划、三语内容和事务编排
├── src/projects/                 【不改】复用阶段、待办和进度规则
├── src/calendar/                 【不改】复用本地活动写入契约
├── src/mind/                     【不改】复用笔记序列化和引用索引规则
└── tests/onboarding/             【新增】临时 SQLite 下的首次初始化与隔离回归
```

桌面宿主提供首次创建的可信来源，不能由渲染进程传入任意用户 ID 来触发。Core 统一持有内容结构和关联规则。三种语言共用阶段顺序、勾选状态、颜色和日期计算，只选用一种语言的内容。复用现有语言解析，整批只取一次用户时区下的今天。

在同一 SQLite 写事务中复核资格和独立于引导进度的一次性标记，依次创建项目、关联活动、两篇笔记和必要索引，最后写入完成标记。异常全部回滚，仅仍处于首次初始化且未成功的资料库可重试。并发窗口不得各写一份。提交后再让界面读取数据。日志只记录结果码，不记录正文、标题或用户标识。

用本事务返回的 ID 和对应语言的标题将 `{{project}}`、`{{event}}` 转为现有笔记引用，例如 `[[project:123|整理我的工作空间]]`、`[[event:456|整理近期计划]]`。示例编号不得硬编码。通过现有笔记规则同步生成纯文本、索引与引用关系。编辑器应还原成可点击的 `mindRef` 节点。欢迎笔记和工作空间笔记共用同一个项目。用户之后修改或删除对象时沿用普通数据行为。

## 4. 验证与上线

用临时资料库分别走三种语言的首次初始化，核对项目阶段、日期、提醒、笔记顺序、富文本和三处引用跳转。验证项目与笔记待办互不联动。覆盖跨日、双窗口竞争、中途失败、重启、升级、导入、切换语言和 WebHost 注册。比较前后业务文件目录，确认无新增内容文件、外发请求或提醒。

上线仅限桌面端。回滚时关闭新增初始化入口，保留已写入的用户数据和完成标记，不批量删除用户可能编辑过的内容。

## 5. 风险与待确认问题

| 风险 | 影响 | 对策 |
|---|---|---|
| 空库被误认为新用户 | 老用户收到示例 | 要求有明确的新建事实，导入或恢复优先 |
| 首次读取早于语言确认 | 混用语言或先显示空白 | 首次初始化入口统一等待语言和事务结果 |
| 引用只写成展示文字 | 无法跳转或搜索 | 验证重启后引用节点、侧栏关联和实际目标 |

## 6. 唯一实施 TODO

- [x] `ONB2-001` 桌面端限定触发范围。仅全新本地资料库首次使用生效，升级、恢复和其他宿主不触发。
- [x] `ONB2-002` Core 按语言生成项目与日程。三语的阶段、九条待办状态、日期、关联和无提醒行为符合定稿。
- [ ] `ONB2-003` Core 与笔记编辑器还原两篇笔记。三处引用可跳转，表格、样式和复选项可编辑，首篇默认展示。
- [ ] `ONB2-004` 桌面端验证幂等与回滚。并发仅一份，失败不残留，删除后不重建，无示例文件或外部副作用。
