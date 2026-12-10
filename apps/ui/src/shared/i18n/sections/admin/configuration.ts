export const configUi = {
  'zh-CN': { registrationVerificationTitle: '注册邮箱认证', registrationVerificationHint: '控制新用户注册时是否需要完成邮箱验证码验证', registrationVerificationNote: '需先配置 SMTP；配置后可独立开启或关闭此项。关闭后注册无需邮箱验证码，密码重置、邮箱变更等邮件功能不受影响。', feedbackTitle: '用户反馈邮件', feedbackHint: '收到 Bug、建议或其他反馈时，发送提醒到支持邮箱', securityTitle: '安全告警', securityHint: '重复越权访问触发限流或冻结时发送脱敏邮箱通知', enabled: '开启', disabled: '关闭', supportEmail: '支持邮箱', smtpRequired: '需要先配置上方邮件系统的 SMTP 服务器；关闭后反馈仍会保存。', alertEmail: '告警目标邮箱', alertEmailPlaceholder: "security{'@'}example.com，多个邮箱用逗号分隔", invalidEmail: '邮箱格式无效：{emails}', privacyHint: '只发送事件类型、动作和聚合次数，不包含资源、IP、Token 或正文' },
  'ja-JP': { registrationVerificationTitle: '登録メール認証', registrationVerificationHint: '新規登録時にメール認証コードを必須にするか設定します', registrationVerificationNote: 'SMTP の設定後に、この項目を個別に有効・無効へ切り替えられます。無効にすると登録時のメール認証を省略します。パスワード再設定やメール変更には影響しません。', feedbackTitle: 'ユーザーフィードバックメール', feedbackHint: 'バグや提案を受け取ったとき、サポートメールへ通知します', securityTitle: 'セキュリティ警告', securityHint: '繰り返しの権限外アクセスで制限または凍結した際に、匿名化したメールを送信します', enabled: '有効', disabled: '無効', supportEmail: 'サポートメール', smtpRequired: '先に上のメールシステムで SMTP サーバーを設定してください。無効でもフィードバックは保存されます。', alertEmail: '警告通知先メール', alertEmailPlaceholder: "security{'@'}example.com、複数のメールはカンマ区切り", invalidEmail: 'メール形式が無効です：{emails}', privacyHint: 'イベント種別、操作、集計数のみ送信し、リソース、IP、Token、本文は含めません' },
  'en-US': { registrationVerificationTitle: 'Registration email verification', registrationVerificationHint: 'Choose whether new users must verify their email address to sign up', registrationVerificationNote: 'Configure SMTP first; after that, this option can be enabled or disabled independently. When off, sign-up skips email verification; password resets and email changes are unaffected.', feedbackTitle: 'Feedback email', feedbackHint: 'Send a reminder to the support mailbox when users submit bugs or suggestions', securityTitle: 'Security alerts', securityHint: 'Send a redacted email when repeated unauthorized access triggers throttling or suspension', enabled: 'Enabled', disabled: 'Disabled', supportEmail: 'Support email', smtpRequired: 'Configure the SMTP server above first; feedback is still saved when disabled.', alertEmail: 'Alert recipient email', alertEmailPlaceholder: "security{'@'}example.com, separate multiple addresses with commas", invalidEmail: 'Invalid email format: {emails}', privacyHint: 'Only event type, action, and aggregate count are sent; no resource, IP, Token, or body' },
} as const
export const configExtraUi = {
  'zh-CN': { imPlatformsTitle: '支持的即时通讯平台', imPlatformsHint: '控制用户可接入的平台及后台消息处理。', imPlatformsEffect: '关闭平台后会停止该平台的 Bot 消息收发并隐藏接入入口；已绑定信息和历史记录会保留，重新开启后恢复。', imFeishu: '飞书', imQq: 'QQ', imWechat: '微信', imTelegram: 'Telegram', toggleImPlatform: '切换 {platform} 支持状态', database: '数据库', postgresHint: 'PostgreSQL 连接配置', redis: 'Redis 缓存', redisHint: '会话缓存与实时任务队列', host: '主机', port: '端口', databaseName: '数据库名', username: '用户名', password: '密码', keepUnchanged: '留空表示不修改', test: '测试连接', testing: '测试中…', init: '初始化数据库', initializing: '初始化中…', initTitle: '重置连接 + 重建所有表（幂等）', globalSearch: '站内全局搜索', globalSearchHint: '普通文本子串通过 PostgreSQL trigram GIN 索引加速；拼音/罗马音保持现有匹配方式。不影响 Agent 的联网搜索。', globalSearchIndexInfo: '项目、文件、文件夹、日程、联系人、对话、便签、画布便签、Skill、MCP 和定时任务均使用对应索引。', fileStorage: '文件存储', fileStorageHint: '上传文件的存放位置', localDisk: '本地磁盘', aliyunOss: '阿里云 OSS', bucketName: 'Bucket 名', storagePath: '存储路径', objectPrefix: '对象前缀', optionalSuffix: '（选填）', testOss: '测试 OSS 连接', mailSystem: '邮件系统', mailHint: 'SMTP 发信配置，用于用户反馈邮件提醒', ssl: 'SSL（端口 465）', starttls: 'STARTTLS（端口 587）', smtpServer: 'SMTP 服务器', account: '登录账号', loginPassword: '登录密码', sender: '发件人地址', senderKeep: '留空则同登录账号', testRecipient: '测试收件人', sendTest: '测试发送', sending: '发送中…', saveHint: '密码留空表示不修改，填写新值则覆盖', undo: '撤销修改' },
  'ja-JP': { imPlatformsTitle: '対応するメッセージングプラットフォーム', imPlatformsHint: 'ユーザーが接続できるプラットフォームとバックグラウンド処理を制御します。', imPlatformsEffect: '無効にすると Bot の送受信を停止し、接続入口を非表示にします。既存の接続情報と履歴は保持され、再度有効にすると復元します。', imFeishu: 'Feishu', imQq: 'QQ', imWechat: 'WeChat', imTelegram: 'Telegram', toggleImPlatform: '{platform} の対応状態を切り替え', database: 'データベース', postgresHint: 'PostgreSQL 接続設定', redis: 'Redis キャッシュ', redisHint: 'セッションキャッシュとリアルタイムタスクキュー', host: 'ホスト', port: 'ポート', databaseName: 'データベース名', username: 'ユーザー名', password: 'パスワード', keepUnchanged: '空欄＝変更なし', test: '接続テスト', testing: 'テスト中…', init: 'データベースを初期化', initializing: '初期化中…', initTitle: '接続をリセットして全テーブルを再構築（冪等）', globalSearch: 'サイト内グローバル検索', globalSearchHint: '通常の部分一致検索は PostgreSQL trigram GIN インデックスで高速化します。ピンイン/ローマ字検索は既存の方式を維持します。Agent のウェブ検索には影響しません。', globalSearchIndexInfo: 'プロジェクト、ファイル、フォルダー、予定、連絡先、会話、ノート、キャンバスノート、Skill、MCP、定期タスクに対応するインデックスを使用します。', fileStorage: 'ファイルストレージ', fileStorageHint: 'アップロードファイルの保存場所', localDisk: 'ローカルディスク', aliyunOss: 'Alibaba Cloud OSS', bucketName: 'Bucket 名', storagePath: '保存先パス', objectPrefix: 'オブジェクトプレフィックス', optionalSuffix: '（任意）', testOss: 'OSS 接続をテスト', mailSystem: 'メールシステム', mailHint: 'ユーザーフィードバック通知用の SMTP 送信設定', ssl: 'SSL（ポート 465）', starttls: 'STARTTLS（ポート 587）', smtpServer: 'SMTP サーバー', account: 'ログインアカウント', loginPassword: 'ログインパスワード', sender: '送信元アドレス', senderKeep: '空欄ならログインアカウントを使用', sendTest: '送信テスト', sending: '送信中…', saveHint: 'パスワードを空欄にすると変更せず、新しい値で上書きします', undo: '変更を取り消す' },
  'en-US': { imPlatformsTitle: 'Supported IM platforms', imPlatformsHint: 'Control which platforms users can connect and which gateways run.', imPlatformsEffect: 'Disabling a platform stops Bot messaging and hides its connection entry. Existing bindings and history are preserved and resume when re-enabled.', imFeishu: 'Feishu', imQq: 'QQ', imWechat: 'WeChat', imTelegram: 'Telegram', toggleImPlatform: 'Toggle {platform} support', database: 'Database', postgresHint: 'PostgreSQL connection settings', redis: 'Redis cache', redisHint: 'Session cache and real-time task queue', host: 'Host', port: 'Port', databaseName: 'Database name', username: 'Username', password: 'Password', keepUnchanged: 'Leave blank to keep unchanged', test: 'Test connection', testing: 'Testing…', init: 'Initialize database', initializing: 'Initializing…', initTitle: 'Reset connection and rebuild all tables (idempotent)', globalSearch: 'Global search', globalSearchHint: 'PostgreSQL trigram GIN indexes accelerate literal substring searches; pinyin/romaji matching keeps its current behavior. Agent web search is unaffected.', globalSearchIndexInfo: 'Indexes cover projects, files, folders, events, clients, conversations, notes, canvas notes, Skills, MCP servers, and scheduled tasks.', fileStorage: 'File storage', fileStorageHint: 'Where uploaded files are stored', localDisk: 'Local disk', aliyunOss: 'Alibaba Cloud OSS', bucketName: 'Bucket name', storagePath: 'Storage path', objectPrefix: 'Object prefix', optionalSuffix: '(optional)', testOss: 'Test OSS connection', mailSystem: 'Mail system', mailHint: 'SMTP sending settings for user feedback notifications', ssl: 'SSL (port 465)', starttls: 'STARTTLS (port 587)', smtpServer: 'SMTP server', account: 'Login account', loginPassword: 'Login password', sender: 'Sender address', senderKeep: 'Leave blank to use the login account', sendTest: 'Send test', sending: 'Sending…', saveHint: 'Leave the password blank to keep it unchanged; enter a new value to overwrite it', undo: 'Undo changes' },
} as const
Object.assign(configExtraUi['ja-JP'], { testRecipient: 'テスト受信者' })
Object.assign(configExtraUi['en-US'], { testRecipient: 'Test recipient' })
Object.assign(configExtraUi['zh-CN'], { storageUnsupported: 'Gugu 2.0 自托管版仅支持本地文件系统。检测到旧 OSS 配置，请先按迁移流程处理原有对象文件。' })
Object.assign(configExtraUi['ja-JP'], { storageUnsupported: 'GUGU 2.0 のセルフホスト版はローカルファイルシステムのみ対応します。旧 OSS 設定が検出されました。既存オブジェクトの移行を先に完了してください。' })
Object.assign(configExtraUi['en-US'], { storageUnsupported: 'GUGU 2.0 self-hosted supports local files only. A legacy OSS configuration was found; migrate its existing objects before continuing.' })
Object.assign(configExtraUi['zh-CN'], { schemaManagedExternally: '数据库结构由部署迁移流程管理' })
Object.assign(configExtraUi['ja-JP'], { schemaManagedExternally: 'データベース構造はデプロイ時のマイグレーションで管理されます' })
Object.assign(configExtraUi['en-US'], { schemaManagedExternally: 'Database schema is managed by the deployment migration process' })

export const adminConfigMessages = {
  'zh-CN': {
    adminConfig: {
      title: '系统配置',
      description: '修改后点击「保存配置」写入运行配置文件；数据库、Redis 等连接配置需重启 Node Host 后生效',
      saved: '已保存',
      hotUpdated: '配置已保存，重启 Node Host 后生效',
      save: '保存配置',
      egressTitle: '后端代理设置',
      egressDescription: '为支持的后端出站请求配置代理；是否使用由具体模块的安全策略决定。不会自动改变模型提供商、其他平台网关或内部服务的路由。',
      egressEnabled: '启用代理',
      egressScope: '启用后，安全网页抓取和 Telegram Bot API 请求会使用此代理；网页抓取仍通过代理 DoH 校验 DNS 并钉扎 IP。代理失败时不会直连回退，SSRF 防护始终开启。',
      proxyUrl: 'HTTP(S) 代理地址',
      proxyUsername: '代理用户名（可选）',
      proxyPassword: '代理密码（可选）',
      authConfigured: '已配置，留空则保持不变',
      clearAuth: '清除已保存认证',
      authWillClear: '保存时将清除认证',
      testProxy: '测试代理',
      testingProxy: '正在测试…',
      saveProxy: '保存代理',
      savingProxy: '正在保存…',
      egressSaved: '后端代理配置已保存',
      egressSaveFailed: '代理配置保存失败',
      egressTestFailed: '代理测试失败',
      egressLoadFailed: '代理配置读取失败',
      egressRequestFailed: '请求失败（HTTP {status}）',
    },
  },
  'ja-JP': {
    adminConfig: {
      title: 'システム設定',
      description: '変更は実行設定ファイルに保存されます。DB・Redis 設定は Node Host の再起動後に反映されます',
      saved: '保存済み',
      hotUpdated: '設定を保存しました。反映には Node Host の再起動が必要です',
      save: '設定を保存',
      egressTitle: 'バックエンドプロキシ設定',
      egressDescription: '対応するバックエンドの外向きリクエストにプロキシを設定します。利用可否は各モジュールのセキュリティポリシーに従い、Provider API、他のプラットフォームゲートウェイ、内部サービスの経路は自動変更しません。',
      egressEnabled: 'プロキシを有効化',
      egressScope: '有効にすると、安全な Web 取得と Telegram Bot API リクエストがこのプロキシを使用します。Web 取得では引き続きプロキシ経由の DoH と IP ピン留めを行います。障害時に直接接続へ切り替えず、SSRF 保護を維持します。',
      proxyUrl: 'HTTP(S) プロキシ URL',
      proxyUsername: 'プロキシユーザー名（任意）',
      proxyPassword: 'プロキシパスワード（任意）',
      authConfigured: '設定済み。変更しない場合は空欄',
      clearAuth: '保存済み認証を削除',
      authWillClear: '保存時に認証を削除します',
      testProxy: 'プロキシをテスト',
      testingProxy: 'テスト中…',
      saveProxy: 'プロキシを保存',
      savingProxy: '保存中…',
      egressSaved: 'バックエンドプロキシ設定を保存しました',
      egressSaveFailed: 'プロキシ設定を保存できませんでした',
      egressTestFailed: 'プロキシテストに失敗しました',
      egressLoadFailed: 'プロキシ設定を読み込めませんでした',
      egressRequestFailed: 'リクエスト失敗（HTTP {status}）',
    },
  },
  'en-US': {
    adminConfig: {
      title: 'System settings',
      description: 'Changes are saved to the runtime config file; database and Redis settings take effect after restarting Node Host',
      saved: 'Saved',
      hotUpdated: 'Configuration saved; restart Node Host to apply changes',
      save: 'Save configuration',
      egressTitle: 'Backend proxy settings',
      egressDescription: 'Configure a proxy for supported backend outbound requests. Each module applies its own security policy; this does not automatically reroute provider APIs, other platform gateways, or internal services.',
      egressEnabled: 'Enable proxy',
      egressScope: 'When enabled, safe web fetches and Telegram Bot API requests use this proxy. Web fetches still use proxied DoH and IP pinning. Proxy failures never fall back to direct connections. SSRF protection stays enabled.',
      proxyUrl: 'HTTP(S) proxy URL',
      proxyUsername: 'Proxy username (optional)',
      proxyPassword: 'Proxy password (optional)',
      authConfigured: 'Configured; leave blank to keep it',
      clearAuth: 'Clear saved credentials',
      authWillClear: 'Credentials will be cleared on save',
      testProxy: 'Test proxy',
      testingProxy: 'Testing…',
      saveProxy: 'Save proxy',
      savingProxy: 'Saving…',
      egressSaved: 'Backend proxy settings saved',
      egressSaveFailed: 'Could not save proxy settings',
      egressTestFailed: 'Proxy test failed',
      egressLoadFailed: 'Could not load proxy settings',
      egressRequestFailed: 'Request failed (HTTP {status})',
    },
  },
} as const
