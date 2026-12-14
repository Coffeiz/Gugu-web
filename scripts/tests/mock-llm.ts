import { createServer } from 'node:http'
import { json } from 'node:stream/consumers'

// 只绑定回环地址，稳定路径测试不向外部模型发送请求。
const id = 'chatcmpl-e2e-fixed'
const content = '已完成（E2E 模拟模型固定回复）'
createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
    response.writeHead(404).end()
    return
  }
  try {
    const { stream = true, model } = await json(request) as {stream?:boolean,model?:string}
    const meta = { id, model, created: Math.floor(Date.now() / 1000) }
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    if (!stream) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ ...meta, object: 'chat.completion', usage,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }))
      return
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const finish of [false, true]) {
      const choice = { index: 0, delta: finish ? {} : { role: 'assistant', content }, finish_reason: finish ? 'stop' : null }
      const data = { ...meta, object: 'chat.completion.chunk', choices: [choice], usage: finish ? usage : undefined }
      response.write(`data: ${JSON.stringify(data)}\n\n`)
    }
    response.end('data: [DONE]\n\n')
  } catch {
    response.writeHead(400).end()
  }
}).listen(Number(process.env.GUGU_MOCK_LLM_PORT || 8899), '127.0.0.1')
