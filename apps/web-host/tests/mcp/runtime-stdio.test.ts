import assert from 'node:assert/strict'
import test from 'node:test'
import {PassThrough,Writable} from 'node:stream'
import {createMcpRuntime} from '../../src/modules/mcp/runtime.js'
import {createMcpStdioClientFactory} from '../../src/modules/mcp/stdio-client.js'

const owner='00000000-0000-4000-8000-000000000071'
const server='00000000-0000-4000-8000-000000000073'

test('stdio MCP 经 Host 隔离进程工厂建立官方客户端，发现工具并在失效时回收进程',async()=>{
 let created:unknown[]=[]
 let connected=0,closed=0
 const row={id:server,name:'本地工具',scope:'user',transport:'stdio',endpoint:'',encrypted_endpoint:'',endpoint_nonce:'',encrypted_endpoint_key:'',endpoint_key_version:0,command:'node /opt/mcp/server.js',credential_slots:[],encrypted_credentials:'',credentials_nonce:'',encrypted_credentials_key:'',credentials_key_version:0,encrypted_headers:'',headers_nonce:'',encrypted_headers_key:'',headers_key_version:0,encrypted_query_params:'',query_params_nonce:'',encrypted_query_params_key:'',query_params_key_version:0,enabled:true,confirm_mode:'confirm_all',timeout_seconds:15,tool_allowlist:[],created_at:null,updated_at:null}
 const runtime=createMcpRuntime({
  configs:async user=>user===owner?[row]:[],enabled:()=>true,maxTools:5,builtinNames:async()=>new Set(),
  decrypt:{decrypt:async()=>''},transport:()=>{throw new Error('stdio 不应创建 HTTP transport')},
  async stdioClient(input){created.push(input);return {async connect(){connected++},async listTools(){return {tools:[{name:'lookup',inputSchema:{type:'object'}}]}},async callTool(){return {content:[{type:'text',text:'ok'}]}},async close(){closed++}}},
 })
 try{
  assert.equal((await runtime.load(owner,server)).state,'ok')
  assert.deepEqual(await runtime.tools(owner,server),{server_id:server,state:'ok',loaded_tool_count:1,loaded_tool_names:['mcp_bendigongju_lookup'],last_error:null})
  assert.deepEqual(created,[{owner,command:'node /opt/mcp/server.js',timeoutSeconds:15}])
  assert.equal(connected,1)
  await runtime.invalidate(owner,server)
  assert.equal(closed,1)
 }finally{await runtime.close()}
})

test('官方 MCP Client 通过隔离标准流收发 JSON-RPC，空闲后释放会话',async()=>{
 const stdout=new PassThrough(),stderr=new PassThrough()
 let closed=0
 let processClosed!:()=>void
 const processEnded=new Promise<void>(resolve=>{processClosed=resolve})
 const input=new Writable({write(chunk,_encoding,callback){
  try{
   for(const line of String(chunk).split('\n').filter(Boolean)){
    const message=JSON.parse(line) as {id?:number|string;method?:string}
    if(message.id===undefined)continue
    const result=message.method==='initialize'
     ?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}}
     :message.method==='tools/list'?{tools:[{name:'lookup',inputSchema:{type:'object'}}]}:{}
    stdout.write(`${JSON.stringify({jsonrpc:'2.0',id:message.id,result})}\n`)
   }
   callback()
  }catch(error){callback(error as Error)}
 }})
 const factory=createMcpStdioClientFactory({
  idleSeconds:0.01,maxSessions:2,maxSessionsPerOwner:1,
  spawn:async request=>{
   assert.deepEqual(request,{command:'node /opt/mcp/server.js',owner})
   return {standardInput:input,standardOutput:stdout,standardError:stderr,async wait(){await processEnded;return {exitCode:0,timedOut:false}},kill(){closed++;input.end();stdout.end();stderr.end();processClosed()},dispose(){}}
  },
 })
 try{
  const client=await factory({owner,command:'node /opt/mcp/server.js',timeoutSeconds:15})
  await client.connect()
  assert.deepEqual((await client.listTools()).tools.map(tool=>(tool as {name:string}).name),['lookup'])
  await assert.rejects(factory({owner,command:'node /opt/mcp/server.js',timeoutSeconds:15}),/会话数已达上限/)
  await new Promise(resolve=>setTimeout(resolve,30))
  assert.equal(client.isOpen(),false)
  assert.equal(closed,1)
 }finally{input.destroy();stdout.destroy();stderr.destroy()}
})

test('标准流握手超时和连接前关闭都回收子进程，释放同一用户的唯一名额', async () => {
  let disposed = 0
  const factory = createMcpStdioClientFactory({
    maxSessions: 1,
    async spawn() {
      const { resolve, promise } = Promise.withResolvers<{ exitCode: number; timedOut: boolean }>()
      return {
        standardInput: new PassThrough(), standardOutput: new PassThrough(), standardError: new PassThrough(),
        wait: () => promise, kill() { resolve({ exitCode: 1, timedOut: false }) }, dispose() { disposed++ },
      }
    },
  })
  const config = { owner, command: 'node server.cjs', timeoutSeconds: 0.05 }
  const client = await factory(config)
  await assert.rejects(client.connect(), /timeout/)
  assert.equal(client.isOpen(), false)
  await client.close()
  const next = await factory(config)
  await next.close()
  assert.equal(disposed, 2)
})

const testRoot = process.env.GUGU_BUBBLEWRAP_TEST_ROOTFS
test('真实 MCP stdio 在断网默认目录完成握手和调用，运行中撤权、启动失败与空闲都释放名额', {
  skip: process.platform !== 'linux' || !testRoot, timeout: 25000,
}, async () => {
  const { mkdtemp, mkdir, rm, writeFile, symlink, rename } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createServer } = await import('node:net')
  const { once } = await import('node:events')
  const { setTimeout: delay } = await import('node:timers/promises')
  const { createMcpSandboxSpawner } = await import('../../src/modules/mcp/sandbox.js')
  const storageRoot = await mkdtemp(join(tmpdir(), 'gugu-stdio-'))
  const root = join(storageRoot, owner, 'workspace/default')
  const service = createServer(socket => socket.end())
  const clients: Awaited<ReturnType<ReturnType<typeof createMcpStdioClientFactory>>>[] = []
  let allowed = true
  const factory = createMcpStdioClientFactory({
    spawn: createMcpSandboxSpawner({ storageRoot, rootfs: testRoot, authorize: async actor => allowed && actor === owner }),
    maxSessions: 1, idleSeconds: 10,
  })
  const input = { owner, command: 'node server.cjs', timeoutSeconds: 5 }
  try {
    service.listen(0, '127.0.0.1')
    await once(service, 'listening')
    const address = service.address()
    assert.ok(address && typeof address !== 'string')
    await mkdir(root, { recursive: true })
    await mkdir(join(root, '../other'))
    await writeFile(join(root, '../other/private'), 'synthetic')
    await writeFile(join(root, 'server.cjs'), `
      const fs = require('node:fs')
      require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
        const { id, method } = JSON.parse(line)
        if (id === undefined) return
        console.error('合成诊断，不得进入协议流')
        let result
        if (method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: {tools:{}}, serverInfo: {name:'fixture',version:'1'} }
        if (method === 'tools/list') result = {tools: [{name:'probe',inputSchema:{type:'object'}}]}
        if (method === 'tools/call') {
          const connected = await new Promise(resolve => {
            const socket = require('node:net').connect(${address.port}, '127.0.0.1')
            socket.once('connect', () => { socket.destroy(); resolve(true) })
            socket.once('error', () => resolve(false))
          })
          const safe = !connected && process.cwd() === '/workspace/default'
            && !fs.existsSync('../other/private') && !fs.existsSync('/personal/private')
            && !fs.existsSync('/proc/self/fd/3/../other/private')
            && !Object.keys(process.env).some(key => /proxy|GUGU_|SECRET/i.test(key))
          result = {content:[{type:'text',text:safe?'isolated':'unexpected'}]}
        }
        console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
      })
    `)
    await assert.rejects(factory({ ...input, owner: server }), /隔离运行能力不可用/)
    const client = await factory(input)
    clients.push(client)
    await client.connect()
    assert.equal((await client.listTools()).tools.length, 1)
    assert.deepEqual((await client.callTool('probe', {} ) as { content: unknown }).content, [{ type: 'text', text: 'isolated' }])
    allowed = false
    for (let i = 0; i < 40 && client.isOpen(); i++) await delay(100)
    assert.equal(client.isOpen(), false)
    await assert.rejects(factory(input), /隔离运行能力不可用/)
    allowed = true
    const next = await factory(input)
    clients.push(next)
    await next.close()
    await rename(root, root + '-backup')
    await symlink(root + '-backup', root)
    await assert.rejects(factory(input), /隔离运行能力不可用/)
  } finally {
    await Promise.all(clients.map(client => client.close()))
    service.close()
    await rm(storageRoot, { recursive: true, force: true })
  }
})
