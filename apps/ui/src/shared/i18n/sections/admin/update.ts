export const adminUpdateUi = {
  'zh-CN': {
    title: '版本更新',
    description: '更新前请备份数据库、配置、用户文件和密钥。管理后台仅显示部署状态。',
    refresh: '刷新状态',
    modes: { integrated_compose: 'Docker Compose 部署', unknown: '未识别部署方式' },
    reasons: {
      manual_image_update: '请在部署环境中更新 Web Host 镜像，执行数据库迁移并检查服务是否就绪。',
      deployment_unrecognized: '请联系部署管理员确认运行方式，按部署手册手动更新。',
    },
    updateUnavailable: '无法读取部署状态，请稍后刷新。',
  },
  'ja-JP': {
    title: 'バージョン更新',
    description: '更新前にデータベース、設定、ユーザーファイル、鍵をバックアップしてください。管理画面ではデプロイ状況のみ確認できます。',
    refresh: '状態を更新',
    modes: { integrated_compose: 'Docker Compose 環境', unknown: 'デプロイ方法が不明です' },
    reasons: {
      manual_image_update: 'デプロイ環境で Web Host のイメージを更新し、データベースを移行してからサービスの稼働を確認してください。',
      deployment_unrecognized: '管理者にデプロイ方法を確認し、手順書に従って手動で更新してください。',
    },
    updateUnavailable: 'デプロイ状況を取得できません。しばらくしてから再度お試しください。',
  },
  'en-US': {
    title: 'Version updates',
    description: 'Back up the database, configuration, user files and keys before updating. This page only shows deployment status.',
    refresh: 'Refresh status',
    modes: { integrated_compose: 'Docker Compose deployment', unknown: 'Unknown deployment type' },
    reasons: {
      manual_image_update: 'Update the Web Host image in your deployment environment, run database migrations and check service readiness.',
      deployment_unrecognized: 'Ask the administrator to confirm the deployment type and follow the manual update guide.',
    },
    updateUnavailable: 'Could not load deployment status. Try refreshing later.',
  },
} as const
