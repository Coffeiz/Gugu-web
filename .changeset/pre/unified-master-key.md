---
"@gugu/web-host": patch
---

- Improvements | [Web Host] Use a passphrase or an encoded key to protect model credentials. Check the [upgrade notes](https://github.com/Coffeiz/gugu-workspace/blob/v2.0.0-beta.3/docs/ops/deploy_en.md) if your key starts or ends with whitespace. | [Web Host] 支持用口令或编码密钥保护模型凭据。原密钥首尾含空白时，请先查看[升级说明](https://github.com/Coffeiz/gugu-workspace/blob/v2.0.0-beta.3/docs/ops/deploy.md)。
- Fixes | [Web Host] Fix an upgrade error after restoring a PostgreSQL backup with `pg_restore`. | [Web Host] 修复用 `pg_restore` 恢复 PostgreSQL 备份后，升级可能被误拒的问题。
