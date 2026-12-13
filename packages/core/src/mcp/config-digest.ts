export interface McpDigestConfig {id:string;name:string;transport:string;updated_at:string|null;allowlist:readonly string[]}
/** 摘要输入使用键排序、紧凑分隔符和 ASCII 转义的 JSON。 */
export function mcpConfigDigestPayload(configs:readonly McpDigestConfig[]):string {
 const canonical=configs.map(config=>({allowlist:config.allowlist,id:config.id,name:config.name,transport:config.transport,updated_at:config.updated_at||''}))
 return JSON.stringify(canonical).replace(/[\u007f-\uffff]/g,char=>`\\u${char.charCodeAt(0).toString(16).padStart(4,'0')}`)
}
