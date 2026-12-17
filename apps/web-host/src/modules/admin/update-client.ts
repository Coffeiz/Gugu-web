import { request } from 'node:http'

import { parseDeltaState, type DeltaState } from '@gugu/updater/contracts'
export type { DeltaState } from '@gugu/updater/contracts'

export function requestDelta(socketPath: string, id?: string): Promise<DeltaState> {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path: id ? '/apply/' + id : '/status', method: id ? 'POST' : 'GET',
      signal: AbortSignal.timeout(3000), agent: false,
    }, res => {
      let body = ''
      res.on('error', reject)
      res.on('data', chunk => {
        body += chunk
        if (body.length > 1024) res.destroy(new Error('状态过长'))
      })
      res.on('end', () => {
        try {
          const task = parseDeltaState(JSON.parse(body))
          if (res.statusCode !== (id ? 202 : 200) || (id && (task.id !== id || task.phase !== 'running')))
            throw new Error('无效更新状态')
          resolve(task)
        } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.end()
  })
}
