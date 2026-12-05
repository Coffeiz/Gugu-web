import WebSocket, { type ClientOptions } from 'ws';
import { type AddressResolver, type ProxyEndpoint } from '@gugu/core/providers/node';
import type { QqSocket } from './connection.js';
/** 每次握手单独校验并固定DNS；桌面代理由可信Host注入解析器。 */
export declare function createQqSocketFactory(options: {
    allowDirect: true;
    resolve?: AddressResolver;
    resolveProxy?: (url: URL, signal: AbortSignal) => Promise<ProxyEndpoint | undefined>;
    createSocket?(url: string, options: ClientOptions): WebSocket;
}): (value: string, signal: AbortSignal) => Promise<QqSocket>;
