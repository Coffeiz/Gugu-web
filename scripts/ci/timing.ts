import { relative } from 'node:path'
import type { TestEvent } from 'node:test/reporters'

export default async function* timing(events: AsyncIterable<TestEvent>) {
  const report: Record<string, number> = {}
  for await (const event of events) {
    if (event.type !== 'test:complete' || !event.data.file) continue
    const file = relative('tests', event.data.file)
    if (event.data.name === 'tests/' + file) {
      report[file] = Math.ceil(event.data.details.duration_ms)
    }
  }
  yield JSON.stringify(report)
}
