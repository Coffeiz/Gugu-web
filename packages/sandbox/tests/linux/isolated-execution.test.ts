import assert from 'node:assert/strict'
import { mkdtemp, open, readFile, readlink, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { controlledProxy } from '../../dist/linux/bubblewrap/controlled-proxy.js'
import { createServer, connect } from 'node:net'
import { once } from 'node:events'
import { runBubblewrapCommand, runContainerSystemCommand } from '../../dist/linux/bubblewrap/command.js'
import { createBubblewrapPtyBridge } from '../../dist/linux/bubblewrap/pty.js'
import { isolatedShellReadiness } from '../../dist/linux/bubblewrap/readiness.js'
import { openBubblewrapStdio } from '../../dist/linux/bubblewrap/stdio.js'
import { runWhileAuthorized, watchSandboxAuthorization } from '../../dist/authorization.js'

const rootfs = process.env.GUGU_BUBBLEWRAP_TEST_ROOTFS
const container = process.env.GUGU_BUBBLEWRAP_SCOPE === 'container'
const disabled = process.platform !== 'linux' || !rootfs

async function fixture(work) {
  const paths = await Promise.all(['workspace', 'project', 'other'].map(name => mkdtemp(join(tmpdir(), `sandbox-${name}-`))))
  try {
    const [workspace, project, other] = paths
    await writeFile(join(project, 'sample'), 'project')
    await writeFile(join(other, 'sample'), 'different owner')
    const handles = await Promise.all([open(workspace), open(project)])
    try {
      await work({ workspace, project, other, mounts: [
        { descriptor: handles[0].fd, target: '/workspace', readonly: false },
        { descriptor: handles[1].fd, target: '/project', readonly: true },
      ] })
    } finally { await Promise.all(handles.map(handle => handle.close())) }
  } finally { await Promise.all(paths.map(path => rm(path, { recursive: true, force: true }))) }
}

test('运行中授权查询挂起时不重复发起查询，超时按撤权处理', async () => {
  const { resolve, promise } = Promise.withResolvers<void>()
  let queries = 0
  const stop = watchSandboxAuthorization(() => {
    queries++
    return new Promise<boolean>(() => {})
  }, resolve, 5, 30)
  const timeout = setTimeout(() => assert.fail('未能终止授权已不可用的进程'), 1500)
  try {
    await promise
    assert.equal(queries, 1)
  } finally {
    stop()
    clearTimeout(timeout)
  }
})

test('命令先于在途复核结束时，撤权不能放出结果，通过时才交付结果', async () => {
  for (const allowed of [false, true]) {
    const done = Promise.withResolvers<string>()
    const check = Promise.withResolvers<boolean>()
    const guard = setTimeout(() => done.reject(new Error('未复核授权')), 1500)
    try {
      const execution = await runWhileAuthorized(() => {
        done.resolve('output')
        setImmediate(() => check.resolve(allowed))
        return check.promise
      }, () => done.promise, undefined, 5)
      assert.deepEqual(execution, allowed ? { authorized: true, value: 'output' } : { authorized: false })
    } finally {
      clearTimeout(guard)
    }
  }
})

test('命令调用方取消与复核撤权分别处理，执行异常保持原错误', async () => {
  const controller = new AbortController()
  const reason = new Error('主动取消')
  const cancelled = runWhileAuthorized(async () => true, async live => {
    controller.abort(reason)
    assert.equal(live.aborted, true)
    return 'output'
  }, controller.signal)
  await assert.rejects(cancelled, error => error === reason)
  await assert.rejects(runWhileAuthorized(async () => true, async () => { throw reason }), error => error === reason)
})

test('可信运行根实际执行命令、交互终端、标准流并验证私有代理通道', { skip: disabled }, async () => {
  const readiness = await isolatedShellReadiness(rootfs)
  assert.equal(readiness.supported, true, readiness.reason)
  assert.equal(readiness.ptySupported, true)
  assert.equal(readiness.stdioSupported, true)
  assert.equal(readiness.proxyEnforcement, true)
})

test('显式容器系统命令只在受限容器运行，不继承服务环境，超时回收后台进程', { skip: disabled }, async () => {
  const limits = { timeoutMs: 3000, outputBytes: 1024 }
  const signal = AbortSignal.timeout(10_000)
  if (!container) {
    await assert.rejects(runContainerSystemCommand('true', '/', limits, signal), /容器系统执行环境未就绪/)
    return
  }
  await fixture(async ({ workspace }) => {
    const result = await runContainerSystemCommand(`set -e
      test "$(id -u)" -ne 0
      test -d /app
      test -d /data
      test -d /config
      test ! -e /proc/1/environ
      test ! -e /var/run/docker.sock
      test -z "$GUGU_BUBBLEWRAP_SCOPE"
      node -p 'process.cwd()'`, workspace, limits, signal)
    assert.equal(result.ok, true, result.stderr)
    assert.equal(result.stdout.trim(), workspace)
    const stopped = await runContainerSystemCommand(
      'echo started; setsid sh -c "sleep 1; touch leaked" & wait', workspace, { ...limits, timeoutMs: 400 }, signal)
    assert.equal(stopped.timedOut, true)
    assert.match(stopped.stdout, /started/)
    await new Promise(resolve => setTimeout(resolve, 1100))
    await assert.rejects(readFile(join(workspace, 'leaked')), { code: 'ENOENT' })
  })
})

test('独立根内可离线使用 Node、Python、中文绘图、PDF、媒体和文件工具', {
  skip: disabled, timeout: 60_000,
}, async () => {
  await fixture(async ({ mounts, workspace }) => {
    // 仅检查可执行文件会漏掉地址空间不足、动态库或字体缺失，以及只读根无法写入缓存。
    const command = String.raw`set -eu
      grep -qx 'ID=debian' /etc/os-release
      test ! -w /usr/bin/node
      for path in /app /config /data; do test ! -e "$path"; done
      test ! -e /var/run/docker.sock
      test ! -s /etc/machine-id
      grep -qx '# Gugu sandbox has no DNS' /etc/resolv.conf
      if env | rg -qi "^https?_proxy="; then exit 1; fi
      node -e 'if (parseInt(process.versions.node) !== 26) process.exit(1)'
      echo '{"name":"demo","version":"1.0.0","scripts":{"check":"node -p 6*7"}}' > package.json
      test "$(npm --offline --silent run check)" = 42
      npx --version
      git init -q
      getfacl package.json
      curl --version
      jq -e '.name == "demo"' package.json
      zip -q demo.zip package.json
      unzip -p demo.zip package.json | rg -q demo
      xz -k package.json
      xz -dc package.json.xz | cmp - package.json
      test "$(sqlite3 demo.db 'select 6*7')" = 42
      python -m venv env
      env/bin/python -m pip --version
      python3 - <<'PY'
import warnings
from PIL import Image
from matplotlib import pyplot as plt
warnings.filterwarnings("error", message="Glyph .*missing.*")
plt.plot([0, 1])
plt.title("中文字体")
plt.xlabel("sandbox")
plt.savefig("plot.png")
plt.savefig("plot.pdf")
Image.open("plot.png").verify()
PY
      file plot.png | rg -q PNG
      pdftotext plot.pdf plot.txt
      rg -q 中文字体 plot.txt
      rg -q sandbox plot.txt
      ffmpeg -nostdin -loglevel error -threads 1 -i plot.png -threads 1 -c:v mpeg4 demo.mp4
      test "$(ffprobe -v error -select_streams v -show_entries stream=codec_name -of csv=p=0 demo.mp4)" = mpeg4
    `
    const result = await runBubblewrapCommand({ rootfs, mounts, cwd: '/workspace', command },
      { timeoutMs: 50_000, outputBytes: 8192 })
    assert.equal(result.ok, true, result.stderr || result.stdout)
    assert.ok((await readFile(join(workspace, 'demo.mp4'))).length > 0)
  })
})

test('标准流隔离默认目录与环境，能运行 Python 和 Node，撤权后结束服务', {
  skip: disabled, timeout: 10000,
}, async () => {
  await fixture(async ({ mounts }) => {
    let allowed = true
    const task = await openBubblewrapStdio({
      rootfs, directory: { fd: mounts[0].descriptor },
      authorizeRunning: async () => allowed,
      command: [
        'set -eu', 'test "$PWD" = /workspace/default', 'test ! -e /project/sample',
        'if ( : </dev/tty ) 2>/dev/null; then exit 14; fi',
        'test -z "${http_proxy:-}"', 'test ! -S /tmp/gugu-proxy', 'test ! -e /proc/self/fd/3',
        'python3 -B -c "import json"', 'echo diagnostic >&2',
        'exec node -e \'process.stdin.on("data", b => process.stdout.write(process.versions.node.split(".")[0] + ":" + b))\'',
      ].join('; '),
    })
    try {
      let diagnostic = ''
      task.standardError.on('data', chunk => { diagnostic += chunk })
      const reply = once(task.standardOutput, 'data', { signal: AbortSignal.timeout(5000) })
      task.standardInput.write('ready\n')
      assert.equal(String((await reply)[0]), '26:ready\n')
      allowed = false
      assert.notEqual((await task.wait()).exitCode, 0)
      assert.match(diagnostic, /diagnostic/)
    } finally { task.dispose() }
  })
})

test('真实 Linux 命令拥有独立目录视图、网络命名空间与有界执行时间', { skip: disabled }, async () => {
  await fixture(async ({ workspace, other, mounts }) => {
    const run = (command, timeoutMs = 3000) => runBubblewrapCommand(
      { rootfs, mounts, cwd: '/workspace', command },
      { timeoutMs, outputBytes: 4096 },
    )
    const result = await run([
      'set -eu', 'test "$PWD" = /workspace', 'test -f /etc/gugu-sandbox-release',
      'if ( : </dev/tty ) 2>/dev/null; then exit 14; fi',
      'test ! -e /proc/self/fd/3', 'test ! -e /proc/self/fd/4', 'test -r /project/sample',
      `test ! -e '${join(other, 'sample')}'`, 'if (echo x > /project/sample) 2>/dev/null; then exit 12; fi',
      'echo workspace > result', container ? 'test ! -e /proc/self && test ! -e /app && test ! -e /config' : 'readlink /proc/self/ns/net',
    ].join('; '))
    assert.equal(result.ok, true)
    if (!container) assert.notEqual(result.stdout.trim(), await readlink('/proc/self/ns/net'))
    const server = createServer(socket => socket.destroy())
    server.listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      const port = (server.address() as import('node:net').AddressInfo).port
      const probe = await run(`bash -c 'if true >/dev/tcp/127.0.0.1/${port}; then exit 1; fi; echo isolated'`)
      assert.equal(probe.stdout.trim(), 'isolated')
      assert.equal(probe.ok, true)
    } finally { server.close() }
    if (container) {
      const restricted = await run([
        'set -eu', 'test -z "${SECRET_KEY:-}"', 'test "$(ulimit -v)" = 1048576 && test "$(ulimit -d)" = 262144',
        'command -v unshare', 'if unshare -Ur true; then exit 1; fi',
        'if touch /etc/unexpected; then exit 1; fi',
      ].join('; '))
      assert.equal(restricted.ok, true)
    }
    assert.equal(await readFile(join(workspace, 'result'), 'utf8'), 'workspace\n')
    assert.equal((await run('while :; do :; done', 150)).timedOut, true)
  })
})

test('真实 Linux PTY 传递目录句柄、输入与窗口尺寸，并在关闭后回收进程', { skip: disabled }, async () => {
  await fixture(async ({ workspace, mounts }) => {
    const pty = await createBubblewrapPtyBridge(rootfs).open({
      terminalId: 'sandbox-test', sandboxCwd: '/workspace', sandboxMounts: mounts,
      rows: 24, cols: 80, networkProfile: 'none', timeoutMs: 6000,
    })
    let cgroup
    try {
      const seen = (async () => {
        let tail = ''
        const output = pty.output()[Symbol.asyncIterator]()
        for (;;) {
          const chunk = await output.next()
          if (chunk.done) return false
          tail = (tail + Buffer.from(chunk.value).toString('utf8')).slice(-4096)
          if (tail.includes('GUGU_PTY_OK')) return true
        }
      })()
      await pty.resize(102, 40)
      await pty.write(Buffer.from([
        'test -t 0', 'test ! -e /proc/self/fd/4', 'test ! -e /proc/self/fd/5',
        'test -r /project/sample', '! (echo x > /project/sample)', 'stty size > result',
        "printf '%s%s\\n' GUGU_ PTY_OK",
      ].join(' && ') + '\n'))
      assert.equal(await seen, true)
      assert.equal(await readFile(join(workspace, 'result'), 'utf8'), '40 102\n')
      const path = (await readFile(`/proc/${pty.pid}/cgroup`, 'utf8')).trim().split('::')[1]
      if (container) {
        assert.equal(path, '/')
        assert.match(await readFile(`/proc/${pty.pid}/limits`, 'utf8'), /Max address space\s+1073741824\s+1073741824/)
      } else assert.match(path, /\.scope$/)
      cgroup = join('/sys/fs/cgroup', path)
      const limit = async name => (await readFile(join(cgroup, name), 'utf8')).trim()
      const pids = Number(await limit('pids.max'))
      if (container) assert.ok(Number.isSafeInteger(pids) && pids > 0 && pids <= 512)
      else assert.equal(pids, 64)
      assert.equal(await limit('memory.max'), container ? '2147483648' : '268435456')
      assert.equal(await limit('cpu.max'), container ? '200000 100000' : '100000 100000')
    } finally { await pty.close() }
    if (container) {
      await assert.rejects(readFile(`/proc/${pty.pid}/status`), { code: 'ENOENT' })
      return
    }
    for (let attempt = 0; attempt < 20; attempt++) {
      const population = await readFile(join(cgroup, 'cgroup.events'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT' && error.code !== 'ENODEV') throw error
        return 'populated 0'
      })
      if (/^populated 0$/m.test(population)) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert.fail('关闭 PTY 后仍有沙盒进程')
  })
})

test('容器资源与进程隔离逐项校验，缺失限额时不能通过', async () => {
  const { containerIsolationChecks } = await import('../../dist/linux/bubblewrap/command.js')
  const files = new Map([
    ['cpu.max', '200000 100000'], ['memory.max', '2147483648'], ['memory.swap.max', '0'], ['pids.max', '512'],
    ['cgroup', '0::/'], ['status', 'NoNewPrivs: 1\nCapBnd: 0000000000000000\nSeccomp: 2'],
  ])
  const checks = () => containerIsolationChecks(path => files.get(path.split('/').at(-1)) ?? '')
  assert.ok(Object.values(checks()).every(Boolean))
  files.set('status', 'NoNewPrivs: 0\nCapBnd: 00000000a80425fb\nSeccomp: 2')
  files.set('cpu.max', 'max 100000')
  files.set('memory.max', 'max')
  files.delete('memory.swap.max')
  assert.deepEqual(checks(), { cpu: false, memory: false, swap: false, pids: true, cgroup: true,
    noNewPrivileges: false, capabilities: false, seccomp: true })
})

test('受控出站只连指定代理，普通命令和 PTY 共享策略，断网时不暴露代理', { skip: disabled }, async () => {
  await fixture(async ({ mounts }) => {
    let contacted = false
    const server = createServer(socket => { contacted = true; socket.destroy() })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const port = (server.address() as import('node:net').AddressInfo).port
      const egressProxyUrl = `http://127.0.0.1:${port}`
      const probe = `test "$https_proxy" = "$http_proxy" && test -n "$http_proxy" || exit 1
        if true >/dev/tcp/127.0.0.1/${port}; then exit 2; fi
        exec 7<>/dev/tcp/127.0.0.1/18080
        printf "CONNECT 127.0.0.1:443 HTTP/1.1\\r\\nHost: 127.0.0.1:443\\r\\n\\r\\n" >&7
        head -1 <&7`
      const run = (command: string, proxy?: string) => runBubblewrapCommand(
        { rootfs, mounts, cwd: '/workspace', command, egressProxyUrl: proxy },
        { timeoutMs: 3000, outputBytes: 4096 })
      assert.equal((await run('test -z "$http_proxy" && test ! -S /tmp/gugu-proxy')).ok, true)
      await assert.rejects(run('true', 'http://example.invalid:3128'))
      const result = await run(`bash -ec '${probe}'`, egressProxyUrl)
      assert.match(result.stdout, /403 Forbidden/, result.stderr)
      assert.equal(contacted, false)
      assert.equal(result.ok, true)
      const pty = await createBubblewrapPtyBridge(rootfs).open({
        terminalId: 'proxy', sandboxCwd: '/workspace', sandboxMounts: mounts, networkProfile: 'egress',
        egressProxyUrl: 'builtin', cols: 80, rows: 24, timeoutMs: 4000,
      })
      try {
        await pty.write(Buffer.from(probe + '\nexit\n'))
        let output = ''
        for await (const chunk of pty.output()) {
          output += Buffer.from(chunk).toString()
          if (output.includes('403 Forbidden')) break
        }
        assert.match(output, /403 Forbidden/)
      } finally { await pty.close() }
    } finally { server.close() }
  })
})

test('标准流和 PTY 刚启动就关闭、命令立即取消时，启动进程和管道都能回收', {
  skip: disabled, timeout: 12000,
}, async () => {
  await fixture(async ({ mounts }) => {
    const bridge = createBubblewrapPtyBridge(rootfs)
    for (let attempt = 0; attempt < 12; attempt++) {
      const task = await openBubblewrapStdio({
        rootfs, directory: { fd: mounts[0].descriptor }, command: 'sleep 30', authorizeRunning: async () => true,
      })
      try {
        // 覆盖刚 fork 到命名空间就绪之间的不同阶段。
        if (attempt % 3) await new Promise(resolve => setTimeout(resolve, attempt % 3))
        task.standardInput.end()
        task.kill()
        assert.notEqual((await task.wait()).exitCode, 0)
      } finally { task.dispose() }
      const pty = await bridge.open({
        terminalId: 'quick-close', sandboxCwd: '/workspace', sandboxMounts: mounts,
        rows: 24, cols: 80, networkProfile: 'none',
      })
      await pty.close()
      await assert.rejects(readFile(`/proc/${pty.pid}/status`), { code: 'ENOENT' })
      const controller = new AbortController()
      const command = runBubblewrapCommand({ rootfs, mounts, cwd: '/workspace', command: 'sleep 30' },
        { timeoutMs: 3000, outputBytes: 128 }, controller.signal)
      controller.abort()
      await assert.rejects(command, { name: 'AbortError' })
    }
  })
})

test('超时、输出超限和取消都会回收子进程，不能在命令结束后继续写入', { skip: disabled }, async () => {
  await fixture(async ({ workspace, mounts }) => {
    const execute = (command: string, signal?: AbortSignal, timeoutMs = 3000) => runBubblewrapCommand(
      { rootfs, mounts, cwd: '/workspace', command },
      { timeoutMs, outputBytes: 128, stopOnOutputLimit: true }, signal,
    )
    const child = '(sleep 1; echo late > result) & '
    assert.equal((await execute(child + 'sleep 3', undefined, 250)).timedOut, true)
    const limited = await execute(child + 'yes output')
    assert.equal(limited.truncated, true)
    assert.equal(limited.timedOut, false)
    assert.equal(Buffer.byteLength(limited.stdout), 128)
    await assert.rejects(execute(child + 'sleep 3', AbortSignal.timeout(250)), { name: 'TimeoutError' })
    await new Promise(resolve => setTimeout(resolve, 1200))
    await assert.rejects(readFile(join(workspace, 'result')), { code: 'ENOENT' })
  })
})

test('受控代理在上游前拦截非公网和混合解析，固定数字地址并移除代理凭据', { timeout: 8000 }, async () => {
  const requests: string[] = []
  const listen = async (server: import('node:net').Server) => {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return (server.address() as import('node:net').AddressInfo).port
  }
  const upstream = createServer(socket => {
    socket.on('error', () => socket.destroy())
    socket.once('data', chunk => {
      requests.push(chunk.toString())
      socket.write('HTTP/1.1 200 OK\r\n\r\n')
      socket.once('data', body => {
        requests.push(body.toString())
        socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok')
      })
    })
  })
  const port = await listen(upstream)
  const proxy = controlledProxy('http://127.0.0.1:' + port, async name =>
    name === 'mixed.example' ? ['192.0.0.9', '10.0.0.1'] : ['192.0.0.9'])
  const entry = await listen(proxy)
  async function exchange(line: string) {
    const socket = connect(entry, '127.0.0.1')
    socket.write(line + ' HTTP/1.1\r\nHost: other.example\r\nProxy-Authorization: synthetic\r\n\r\n')
    let text = ''
    for await (const chunk of socket) {
      text += chunk.toString()
      if (text.includes('200 Connection Established')) break
    }
    return text
  }
  try {
    for (const line of ['CONNECT [::1]:443', 'CONNECT [::ffff:127.0.0.1]:443', 'CONNECT localhost.:443',
      'CONNECT site.example:80', 'CONNECT mixed.example:443', 'GET http://127.1', 'GET http://169.254.169.254/',
      'GET http://other.example:8080', 'GET http://foo.internal/', 'GET http://user@other.example/']) {
      assert.match(await exchange(line), /403 Forbidden/, line)
    }
    assert.equal(requests.length, 0)
    assert.match(await exchange('GET http://site.example/@scope/a?q=1'), /200 OK[\s\S]*ok$/)
    assert.match(requests[0]!, /^CONNECT 192\.0\.0\.9:80 /)
    assert.match(requests[1]!, /^GET \/@scope\/a\?q=1 HTTP\/1.1\r\nhost: site.example/i)
    assert.doesNotMatch(requests.join(''), /synthetic|other.example/)
    assert.match(await exchange('CONNECT site.example:443'), /200 Connection Established/)
    assert.match(requests[2]!, /^CONNECT 192\.0\.0\.9:443 /)
    upstream.close()
    assert.match(await exchange('CONNECT site.example:443'), /502 Bad Gateway/)
  } finally { proxy.close(); upstream.close() }
})

test('后台观察器保留截断后的输出和进程活动，前台限额不变', { skip: disabled }, async () => {
  const { shellActivity, sampleShell } = await import('../../dist/activity.js')
  await fixture(async ({ mounts }) => {
    const request = { rootfs, mounts, cwd: '/workspace', command: 'echo first; echo second >&2; sleep 1' }
    const limits = { timeoutMs: 3600000, outputBytes: 3 }
    await assert.rejects(runBubblewrapCommand(request, limits))
    let activity: ReturnType<typeof sampleShell> | undefined
    const output = { stdout: '', stderr: '' }
    const result = await shellActivity.run({
      start(pid) { activity = sampleShell(pid!) },
      output(stream, bytes) { output[stream] += bytes.toString() },
    }, () => runBubblewrapCommand(request, limits))
    assert.equal(result.ok, true)
    assert.equal(result.truncated, true)
    assert.equal(output.stdout, 'first\n')
    assert.equal(output.stderr, 'second\n')
    assert.ok((await activity)?.size)
  })
})
