import { request } from 'node:http'

export type DeltaState = { id: string; bytes: number; size: number; phase: 'ready' | 'running' | 'done' | 'failed' }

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
          const { id: key, bytes, size, phase } = JSON.parse(body)
          if (res.statusCode !== (id ? 202 : 200) || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)
              || (id && (key !== id || phase !== 'running')) || !Number.isSafeInteger(bytes) || bytes <= 0
              || !Number.isSafeInteger(size) || size <= 0 || !['ready', 'running', 'done', 'failed'].includes(phase))
            throw new Error('无效更新状态')
          resolve({ id: key, bytes, size, phase })
        } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.end()
  })
}
