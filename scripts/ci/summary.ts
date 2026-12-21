import { readFileSync } from 'node:fs'

type Run = { jobs: {name:string,started_at:string,completed_at:string,conclusion:string}[] }
const run: Run = JSON.parse(readFileSync(0, 'utf8'))
console.log('| 任务 | 结果 | 执行秒数 |\n|---|---|---:|')
let total = 0
for (const job of run.jobs) {
  if (!job.completed_at) continue
  const seconds = Math.max(0, Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000
  console.log('|', job.name, '|', job.conclusion, '|', seconds, '|')
  total += seconds
}
console.log('\n已完成任务累计用时', total, '秒（含并行任务）')
