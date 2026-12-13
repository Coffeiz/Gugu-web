import { Agent } from 'node:https';
import type { Socket } from 'node:net';
/** 为只接受 HTTPS Agent 的 SDK 接入已完成 CONNECT 与 TLS 的受控代理隧道。 */
export declare function createProxyTunnelAgent(openTunnel: () => Promise<Socket>): Agent;
