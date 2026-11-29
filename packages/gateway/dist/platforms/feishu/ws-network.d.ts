import { Agent } from 'node:https';
import { type AddressResolver, type ProxyEndpoint } from '@gugu/core/providers/node';
/** 官方SDK只支持HTTPS Agent注入；每个Bot独立实例，不把会话ticket写入日志。 */
export declare function createFeishuWsNetwork(options: {
    /** Host确认本连接可使用直连；配置代理解析器时按系统代理建立受控隧道。 */
    allowDirect: true;
    resolve?: AddressResolver;
    resolveProxy?: (url: URL, signal: AbortSignal) => Promise<ProxyEndpoint | undefined>;
}): {
    agent: Agent;
    validateEndpoint(value: string, signal: AbortSignal): Promise<void>;
    close(): Promise<void>;
};
