import type { Server } from 'node:http'

/**
 * 关闭测试用 HTTP 服务。keep-alive 连接会让 server.close 一直挂起，
 * Windows 上清理耗时明显长于 macOS；先断开连接再关闭。
 */
export function closeHttpServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise<void>(resolve => server.close(() => resolve()))
}
