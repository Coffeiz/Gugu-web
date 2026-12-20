import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stageWeb } from './stage-web.ts'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gugu-web-release-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('Web 发布暂存保留间接生产依赖、源码导出和许可，排除配置、开发工具和本地数据', t => {
  const root = fixture(t)
  function file(path, data = '') {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  for (const path of ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.npmrc',
    'LICENSE', 'NOTICE', 'licenses/THIRD-PARTY-NOTICES.md', 'apps/web-host/THIRD_PARTY_NOTICES.md',
    'apps/ui/dist/index.html', 'apps/web-host/dist/main.js', 'apps/web-host/.env', 'apps/web-host/config.override.json',
    'packages/core/dist/index.js', 'packages/sync/src/index.ts', 'packages/core/tests/data.json']) file(path)
  file('apps/web-host/package.json', JSON.stringify({ files: ['dist'], dependencies: { '@gugu/core': 'workspace:*' },
    devDependencies: { '@gugu/test': 'workspace:*' } }))
  file('packages/core/package.json', JSON.stringify({ files: ['dist'], dependencies: { '@gugu/sync': 'workspace:*' } }))
  file('packages/sync/package.json', JSON.stringify({ files: ['src'], devDependencies: { '@microsoft/mxc-sdk': '1' } }))
  const dest = join(root, 'output')
  stageWeb(root, dest)
  for (const path of ['packages/sync/src/index.ts', 'packages/core/dist/index.js', 'apps/web-host/dist/main.js',
    'apps/ui/dist/index.html', 'licenses/THIRD-PARTY-NOTICES.md'])
    assert.ok(existsSync(join(dest, path)), path)
  for (const path of ['apps/web-host/config.override.json', 'apps/web-host/.env', 'packages/core/tests', 'packages/test'])
    assert.equal(existsSync(join(dest, path)), false, path)
  assert.throws(() => stageWeb(root, dest), { code: 'EEXIST' })
  for (const section of ['dependencies', 'optionalDependencies']) {
    for (const name of ['@microsoft/mxc-sdk', 'node-pty']) {
      file('packages/sync/package.json', JSON.stringify({ name: '@gugu/sync', files: ['src'], [section]: { [name]: '1' } }))
      assert.throws(() => stageWeb(root, join(root, section + '-' + name.split('/').at(-1))), error =>
        error instanceof Error && error.message.includes(name) && error.message.includes('@gugu/sync'))
    }
  }
})

test('容器入口只在启动服务时初始化空挂载的用户目录，保留已有数据并拒绝非目录和符号链接', {
  skip: process.platform === 'win32',
}, t => {
  const root = fixture(t)
  const entry = fileURLToPath(new URL('../../apps/web-host/deploy/production-entry.mjs', import.meta.url))
  const users = join(root, 'data/users')
  mkdirSync(dirname(users))
  mkdirSync(join(root, 'apps/web-host/dist'), { recursive: true })
  for (const cmd of ['main', 'migrate']) writeFileSync(join(root, 'apps/web-host/dist', cmd + '.js'), '')
  const run = (cmd, ...args) => spawnSync(process.execPath, [entry, 'apps/web-host/dist/' + cmd + '.js', ...args], {
    cwd: root, encoding: 'utf8', env: { STORAGE__LOCAL_PATH: users },
  })
  assert.equal(run('migrate', 'check').status, 0)
  assert.equal(existsSync(users), false)
  assert.equal(run('main').status, 0)
  writeFileSync(join(users, 'marker'), '持久化')
  assert.equal(run('main').status, 0)
  assert.equal(readFileSync(join(users, 'marker'), 'utf8'), '持久化')
  rmSync(users, { recursive: true })
  writeFileSync(users, '保留')
  const rejected = run('main')
  assert.equal(rejected.status, 1)
  assert.equal(rejected.stderr.includes(users), false)
  assert.equal(readFileSync(users, 'utf8'), '保留')
  rmSync(users)
  symlinkSync(root, users)
  assert.equal(run('main').status, 1)
})

test('版本元数据不影响制品层', () => {
  const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8')
  const stage = dockerfile.split(/^FROM .* AS runtime$/m).at(-1)
  const lastLayer = [...stage.matchAll(/^(?:COPY|RUN|ADD)\b/gm)].at(-1).index
  for (const key of ['GUGU_VERSION', 'GUGU_REVISION']) assert.ok(stage.indexOf('ARG ' + key) > lastLayer)

})

const image = process.env.GUGU_STANDALONE_TEST_IMAGE
test('单容器空库初始化、自动迁移、重启持久化和旧库保护', { skip: !image }, async t => {
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
  const config = JSON.parse(docker('image', 'inspect', '-f', '{{json .Config}}', image!))
  assert.deepEqual(Object.keys(config.Volumes).sort(), ['/config', '/data'])
  assert.deepEqual(Object.keys(config.ExposedPorts), ['9595/tcp'])
  for (const item of config.Env) assert.doesNotMatch(item.split('=')[0], /^GUGU_(DB_|REDIS_|WEBUI_(DATABASE_|REDIS_|PG_)|EMBEDDED_DEPS)/)
  const external = spawnSync('docker', ['run', '--rm', '--network', 'none', '-e', 'GUGU_DB_HOST=db.example', image!], { encoding: 'utf8' })
  assert.equal(external.status, 1)
  const id = docker('run', '--network', 'none', '-d', image!)
  t.after(() => docker('rm', '-fv', id))
  const run = (...args: string[]) => docker('exec', id, ...args)
  const ready = async () => {
    for (let i = 0; i < 60; i++) {
      if (docker('inspect', '-f', '{{.State.Running}}', id) !== 'true') assert.fail('单容器提前退出')
      if (run('node', '-e', "fetch('http://127.0.0.1:9595/health/ready').then(r=>console.log(r.status)).catch(()=>{})") === '200') return
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    assert.fail('单容器启动超时')
  }
  await ready()
  // 镜像包含一份可信工具根。普通 Docker 参数未提供隔离能力时，Web 可用但命令不能执行。
  run('setpriv', '--bounding-set=-all', '--no-new-privs', '--reuid=node', '--regid=node', '--clear-groups',
    'node', '--input-type=module', '-e', `
      import assert from 'node:assert/strict'
      import { statSync } from 'node:fs'
      import { isolatedShellReadiness } from './packages/sandbox/dist/linux/bubblewrap/readiness.js'
      import { runContainerSystemCommand } from './packages/sandbox/dist/linux/bubblewrap/command.js'
      const root = process.env.GUGU_BUBBLEWRAP_ROOTFS
      const status = await isolatedShellReadiness(root)
      assert.equal(status.checks.rootfs, true)
      assert.equal(status.supported, false)
      await assert.rejects(runContainerSystemCommand('true', '/', { timeoutMs: 1000, outputBytes: 512 }, new AbortController().signal))
      const outer = statSync('/usr/local/bin/node'), inner = statSync(root + '/usr/bin/node')
      assert.deepEqual([outer.dev, outer.ino], [inner.dev, inner.ino])
    `)
  run('node', '-e', `(async () => {
    for (const path of ['/projects', '/admin/login', '/licenses.json']) {
      const res = await fetch('http://127.0.0.1:9595' + path, { headers: { Accept: 'text/html' } })
      if (!res.ok) process.exit(1)
    }
  })()`)
  // 临时卷中的随机口令仅在容器内读取，验证安装同步触发器后迁移台账仍一致。
  run('node', '-e', `
    process.env.PGPASSWORD = require('node:fs').readFileSync('/config/.postgres-password', 'utf8').trim()
    process.env.GUGU_WEBUI_DATABASE_URL = 'postgresql://gugu@127.0.0.1:5432/gugu'
    require('node:child_process').execFileSync(process.execPath, ['apps/web-host/dist/migrate.js', 'check'], { stdio: 'ignore' })
  `)
  const sql = (query: string) => run('psql', '-U', 'gugu', '-d', 'gugu', '-Atc', query)
  assert.match(sql('SHOW server_version'), /^19\./)
  assert.match(run('psql', '--version'), /PostgreSQL\) 19\./)
  sql('CREATE TABLE persist_probe(id integer); INSERT INTO persist_probe VALUES (19)')
  run('redis-cli', 'set', 'probe', 'ok')
  docker('restart', '-t', '35', id)
  await ready()
  assert.equal(sql('SELECT id FROM persist_probe'), '19')
  assert.equal(run('redis-cli', 'get', 'probe'), 'ok')
  docker('run', '--rm', '--network', 'none', image!, 'sh', '-ec',
    'mkdir /data/postgres; echo 18 > /data/postgres/PG_VERSION; ' +
    'if node apps/web-host/deploy/embedded.ts; then exit 1; fi; ' +
    'test "$(cat /data/postgres/PG_VERSION)" = 18 && test ! -e /data/postgres/base')
})
