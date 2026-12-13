import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stageWeb } from './stage-web.mjs'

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

test('生产入口只在启动服务时初始化空挂载的用户目录，保留已有数据并拒绝非目录和符号链接', {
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

test('三套 Compose 配置可解析，默认仅发布 Web 端口，升级复用持久卷，容器不挂宿主 Docker', t => {
  const root = fixture(t)
  const command = process.env.GUGU_COMPOSE_BIN || 'docker'
  const prefix = process.env.GUGU_COMPOSE_BIN ? [] : ['compose']
  if (spawnSync(command, [...prefix, 'version']).status !== 0 && !process.env.CI && !process.env.GUGU_COMPOSE_BIN)
    return t.skip('需要 Docker Compose')
  mkdirSync(join(root, 'apps/web-host/deploy'), { recursive: true })
  const files = ['docker-compose.yml', 'docker-compose.node.prod.yml', 'apps/web-host/deploy/compose.yaml']
  for (const file of files) copyFileSync(new URL('../../' + file, import.meta.url), join(root, file))
  for (const file of ['.env.node.prod', 'apps/web-host/.env']) writeFileSync(join(root, file), '')
  const services = files.map(file => JSON.parse(execFileSync(command,
    [...prefix, '-f', file, 'config', '--format', 'json'], {
      cwd: root, encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GUGU_DB_PASSWORD: 'synthetic', SECRET_KEY: 'synthetic' },
    })))
  for (const { services: { web, postgres, redis } } of services.slice(0, 2)) {
    assert.equal(postgres.ports, undefined)
    assert.equal(redis.ports, undefined)
    assert.deepEqual(web.ports.map(({ host_ip, target }) => [host_ip, target]), [['127.0.0.1', 9595]])
    assert.deepEqual(web.volumes.map(v => v.target).sort(), ['/app/logs', '/config', '/data'])
    assert.deepEqual(web.command, ['apps/web-host/dist/main.js'])
  }
  assert.equal(services[0].services.web.volumes.find(v => v.target === '/data').type, 'volume')
  assert.equal(services[1].services.web.volumes.find(v => v.target === '/data').type, 'bind')
  assert.equal(services[1].volumes.pgdata.external, true)
  assert.deepEqual(Object.keys(services[2].services), ['gugu-webui'])
  for (const config of services) {
    for (const service of Object.values(config.services)) {
      assert.ok(!service.privileged)
      assert.ok(!service.volumes.some(v => v.source.includes('docker.sock')))
    }
  }
})

test('版本元数据不影响制品层，运行镜像使用非特权用户', () => {
  const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8')
  const stage = dockerfile.split(/^FROM .* AS runtime$/m).at(-1)
  const lastLayer = [...stage.matchAll(/^(?:COPY|RUN|ADD)\b/gm)].at(-1).index
  for (const key of ['GUGU_VERSION', 'GUGU_REVISION']) assert.ok(stage.indexOf('ARG ' + key) > lastLayer)
  assert.match(stage, /^USER node$/m)
})
