import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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
  file('packages/sync/package.json', JSON.stringify({ files: ['src'] }))
  const dest = join(root, 'output')
  stageWeb(root, dest)
  for (const path of ['packages/sync/src/index.ts', 'packages/core/dist/index.js', 'apps/web-host/dist/main.js',
    'apps/ui/dist/index.html', 'licenses/THIRD-PARTY-NOTICES.md'])
    assert.ok(existsSync(join(dest, path)), path)
  for (const path of ['apps/web-host/config.override.json', 'apps/web-host/.env', 'packages/core/tests', 'packages/test'])
    assert.equal(existsSync(join(dest, path)), false, path)
  assert.throws(() => stageWeb(root, dest), { code: 'EEXIST' })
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

test('镜像直启支持分项连接、完整地址和未配置 Redis 的部署', { skip: process.platform === 'win32' }, t => {
  const root = fixture(t)
  const entry = fileURLToPath(new URL('../../apps/web-host/deploy/production-entry.mjs', import.meta.url))
  const probe = join(root, 'check.mjs')
  writeFileSync(probe, `
    const { GUGU_WEBUI_DATABASE_URL: db, GUGU_WEBUI_REDIS_URL: redis } = process.env
    const host = value => value ? new URL(value).hostname : null
    console.log(JSON.stringify([host(db), host(redis)]))
  `)
  const hosts = env => JSON.parse(execFileSync(process.execPath, [entry, probe], { env, encoding: 'utf8' }))
  const fields = {
    GUGU_DB_HOST: 'db.example', GUGU_DB_PORT: '5432', GUGU_DB_USER: 'gugu', GUGU_DB_NAME: 'gugu',
    GUGU_DB_PASSWORD: 'synthetic', GUGU_REDIS_HOST: 'cache.example', GUGU_REDIS_PORT: '6379',
  }
  assert.deepEqual(hosts(fields), ['db.example', 'cache.example'])
  assert.deepEqual(hosts({ ...fields, GUGU_WEBUI_DATABASE_URL: 'postgresql://external.example/gugu',
    GUGU_WEBUI_REDIS_URL: 'redis://external-cache.example/0' }), ['external.example', 'external-cache.example'])
  assert.deepEqual(hosts({ GUGU_DB_HOST: '', GUGU_REDIS_HOST: '' }), [null, null])
})

test('自部署与单应用 Compose 共用镜像构建入口，默认仅发布 Web 端口并持久化数据', t => {
  const root = fixture(t)
  const command = process.env.GUGU_COMPOSE_BIN || 'docker'
  const prefix = process.env.GUGU_COMPOSE_BIN ? [] : ['compose']
  if (spawnSync(command, [...prefix, 'version']).status !== 0 && !process.env.CI && !process.env.GUGU_COMPOSE_BIN)
    return t.skip('需要 Docker Compose')
  mkdirSync(join(root, 'apps/web-host/deploy'), { recursive: true })
  const files = ['docker-compose.yml', 'apps/web-host/deploy/compose.yaml']
  for (const file of files) copyFileSync(new URL('../../' + file, import.meta.url), join(root, file))
  writeFileSync(join(root, 'apps/web-host/.env'), '')
  const resolveServices = (env = {}) => files.map(file => JSON.parse(execFileSync(command,
    [...prefix, '-f', file, 'config', '--format', 'json'], {
      cwd: root, encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GUGU_DB_PASSWORD: 'synthetic', SECRET_KEY: 'synthetic', ...env },
    })))
  const services = resolveServices()
  const [local, localStandalone] = resolveServices({ GUGU_HTTP_BIND: '127.0.0.1' })
  for (const app of [local.services.web, localStandalone.services['gugu-webui']])
    assert.equal(app.ports[0].host_ip, '127.0.0.1')
  const [integrated, standalone] = services
  const { web, postgres, redis } = integrated.services
  assert.equal(postgres.ports, undefined)
  assert.equal(redis.ports, undefined)
  assert.deepEqual(web.volumes.map(v => v.target).sort(), ['/app/logs', '/config', '/data'])
  assert.deepEqual(web.command, ['apps/web-host/dist/main.js'])
  assert.deepEqual(Object.keys(standalone.services), ['gugu-webui'])
  for (const app of [web, standalone.services['gugu-webui']]) {
    assert.equal(realpathSync(app.build.context), realpathSync(root))
    assert.equal(app.build.dockerfile, 'Dockerfile')
    assert.equal(app.build.target, 'runtime')
    assert.equal(app.user, 'node')
    assert.equal(app.environment.GUGU_EMBEDDED_DEPS, '0')
    assert.equal(app.environment.GUGU_BUBBLEWRAP_SCOPE, 'container')
    assert.equal(app.environment.AGENT__SHELL_SYSTEM_ENABLED, 'false')
    assert.deepEqual(app.cap_drop, ['ALL'])
    assert.ok(app.security_opt.includes('no-new-privileges:true'))
    assert.ok(app.security_opt.some(option => option.startsWith('seccomp=') && option.endsWith('/seccomp.json')))
    assert.ok(!app.security_opt.some(option => option.includes('unconfined')))
    assert.ok(Number(app.cpus) > 0 && Number(app.pids_limit) > 0)
    assert.ok(Number(app.mem_limit) > 0 && app.mem_limit === app.memswap_limit)
    assert.deepEqual(app.ports.map(({ host_ip, target }) => [host_ip, target]), [['0.0.0.0', 9595]])
    assert.equal(app.volumes.find(v => v.target === '/data').type, 'volume')
  }
  for (const config of services) {
    for (const service of Object.values(config.services as Record<string,{privileged?:boolean,volumes:{source:string}[]}>)) {
      assert.ok(!service.privileged)
      assert.ok(!service.volumes.some(v => v.source.includes('docker.sock')))
    }
  }
})

test('版本元数据不影响制品层，Compose 使用非特权用户，单容器只声明两个挂载', () => {
  const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8')
  const stage = dockerfile.split(/^FROM .* AS runtime$/m).at(-1)
  const lastLayer = [...stage.matchAll(/^(?:COPY|RUN|ADD)\b/gm)].at(-1).index
  for (const key of ['GUGU_VERSION', 'GUGU_REVISION']) assert.ok(stage.indexOf('ARG ' + key) > lastLayer)
  const [runtime, standalone] = stage.split(/^FROM runtime AS standalone$/m)
  assert.match(runtime, /^USER node$/m)
  assert.deepEqual(JSON.parse(standalone.match(/^VOLUME (.+)$/m)[1]), ['/data', '/config'])
})

const image = process.env.GUGU_STANDALONE_TEST_IMAGE
test('单容器空库初始化、自动迁移、重启持久化和旧库保护', { skip: !image }, async t => {
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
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
