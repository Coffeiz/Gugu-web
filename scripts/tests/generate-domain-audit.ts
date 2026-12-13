#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { root } from './test-metadata.ts'

const inventory: {items: Array<{domain:string,declaredTestCount:number,[key:string]:unknown}>} = JSON.parse(fs.readFileSync(path.join(root, '.test-reports/inventory.json'), 'utf8'))
const rows = ['# 测试领域审查', '',
  '声明数来自静态扫描。真实执行、跳过原因和耗时以运行器结果为准。', '',
  '| 领域 | 文件 | 声明 | 依赖外部服务 | 显式跳过 | 未登记 |', '| --- | ---: | ---: | ---: | ---: | ---: |']
for (const [domain, items] of Object.entries(Object.groupBy(inventory.items, item => item.domain))) {
  const counts = [domain, items.length, items.reduce((sum, item) => sum + item.declaredTestCount, 0),
    items.filter(item => item.externalDependency).length, items.filter(item => item.hasSkip).length,
    items.filter(item => item.ownerReview === '待复核').length]
  rows.push(`| ${counts.join(' | ')} |`)
}
fs.writeFileSync(path.join(root, '.test-reports/domains.md'), rows.join('\n') + '\n')
