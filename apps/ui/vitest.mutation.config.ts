import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Stryker 的隔离副本只含 UI 文件，不加载依赖仓库外层技能资源的应用配置。
export default defineConfig({
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src/shared') } },
  test: { include: ['tests/files/optimisticMutation.test.ts'] },
})
