import assert from 'node:assert/strict'
import test from 'node:test'
import { bubblewrapArguments } from '@gugu/sandbox/linux/bubblewrap'

const request = {
  rootfs: '/sandbox-root', cwd: '/workspace/current', command: 'pwd',
  mounts: [{ descriptor: 3, target: '/workspace/current', readonly: false }],
}

test('沙盒使用独立只读根与明确的工作区目标，并将命令作为独立参数传递', () => {
  const args = bubblewrapArguments(request)
  assert.ok(args.includes('--unshare-all') && args.includes('--die-with-parent'))
  const root = args.indexOf('--ro-bind')
  assert.deepEqual(args.slice(root, root + 3), ['--ro-bind', '/sandbox-root', '/'])
  assert.ok(args.includes('/workspace/current'))
  assert.deepEqual(args.slice(-4), ['--', '/bin/sh', '-c', 'pwd'])
})

test('拒绝挂载覆盖系统目录、路径穿越和未授权工作目录', () => {
  for (const target of ['/etc', '/workspace/../etc', '/workspace-other'])
    assert.throws(() => bubblewrapArguments({ ...request, mounts: [{ ...request.mounts[0]!, target }] }))
  assert.throws(() => bubblewrapArguments({ ...request, cwd: '/project/other' }))
  assert.throws(() => bubblewrapArguments({ ...request, rootfs: '/' }))
})

test('嵌套只读目录在父目录之后挂载，不能被父目录覆盖', () => {
  const args = bubblewrapArguments({ ...request, mounts: [
    { descriptor: 4, target: '/workspace/current/private', readonly: true },
    ...request.mounts,
  ] })
  const parent = args.indexOf('/workspace/current')
  const child = args.indexOf('/workspace/current/private')
  assert.ok(parent < child)
  assert.deepEqual(args.slice(child - 2, child), ['--ro-bind-fd', '4'])
  assert.ok(!args.includes('--bind') && !args.includes('--ro-bind-try'))
})

test('缺失或伪造目录句柄时不会改用路径挂载', () => {
  for (const descriptor of [undefined, 0, 2, -1, NaN, 3.5]) {
    // 模拟跨过 TypeScript 边界的无效运行时输入。
    assert.throws(() => bubblewrapArguments({ ...request, mounts: [{ ...request.mounts[0]!, descriptor: descriptor as number }] }))
  }
})
