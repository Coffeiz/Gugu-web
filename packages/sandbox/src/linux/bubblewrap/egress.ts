import { controlledProxy } from './controlled-proxy.js'
import type { Socket } from 'node:net'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { once } from 'node:events'

export async function openProxyBridge(value: string) {
  const server = controlledProxy(value)
  const sockets = new Set<Socket>()
  server.on('connection', client => {
    sockets.add(client)
    client.once('close', () => sockets.delete(client))
  })
  server.maxConnections = 16
  const directory = await mkdtemp('/tmp/gugu-egress-')
  const path = directory + '/proxy'
  const close = () => {
    for (const socket of sockets) socket.destroy()
    server.close(() => { void rmdir(directory).catch(() => {}) })
  }
  try {
    server.listen(path)
    await once(server, 'listening')
    server.on('error', close)
    return { path, close }
  } catch (error) {
    close()
    throw error
  }
}

// 在私有网络命名空间内监听，使用 Debian perl-base，自身不需要额外权限。
// 先绑定再启动命令，避免首个请求与监听器竞争。命令退出时 bwrap 回收整个 PID 命名空间。
const relay = String.raw`
use strict;
use IO::Socket::INET;
use IO::Socket::UNIX;
use IO::Select;
my $server = IO::Socket::INET->new(LocalAddr=>"127.0.0.1", LocalPort=>18080, Listen=>16) or die;
my $pid = fork(); die unless defined $pid;
if ($pid) { close $server; exec { $ARGV[0] } @ARGV; die }
open STDIN, "<", "/dev/null";
open STDOUT, ">", "/dev/null";
open STDERR, ">", "/dev/null";
$SIG{CHLD} = "IGNORE";
$SIG{PIPE} = "IGNORE";
while (my $client = $server->accept()) {
  my $child = fork();
  if (!defined($child) || $child) { close $client; next }
  close $server;
  my $proxy = IO::Socket::UNIX->new(Peer=>"/tmp/gugu-proxy") or exit 1;
  my $select = IO::Select->new($client, $proxy);
  while ($select->count) {
    for my $src ($select->can_read) {
      my $dst = $src == $client ? $proxy : $client;
      my $n = sysread($src, my $buf, 16384);
      if (!$n) { $select->remove($src); shutdown($dst,1); next }
      for (my $off = 0; $off < $n;) {
        my $written = syswrite($dst,$buf,$n-$off,$off) or exit 1;
        $off += $written;
      }
    }
  }
  exit 0;
}
`

export function proxyArguments(path: string) {
  if (!/^\/tmp\/gugu-egress-[a-zA-Z0-9]{6}\/proxy$/.test(path)) throw new Error('无效的沙盒代理通道')
  return ['--ro-bind', path, '/tmp/gugu-proxy',
    ...['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY'].flatMap(key =>
      ['--setenv', key, 'http://127.0.0.1:18080']),
    '--', '/usr/bin/perl', '-e', relay, '--']
}
