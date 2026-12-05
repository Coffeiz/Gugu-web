import { Agent } from 'node:https';
/** 为只接受 HTTPS Agent 的 SDK 接入已完成 CONNECT 与 TLS 的受控代理隧道。 */
export function createProxyTunnelAgent(openTunnel) {
    const agent = new Agent({ keepAlive: false, maxSockets: 1, maxFreeSockets: 0 });
    agent.createConnection = (_options, callback) => {
        void openTunnel().then(socket => callback?.(null, socket), () => callback?.(new Error('代理连接失败'), undefined));
        return undefined;
    };
    return agent;
}
