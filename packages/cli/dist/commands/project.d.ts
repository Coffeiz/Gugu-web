import type { CliClient, CliResult } from '../client/client.js';
export interface ProjectCommands {
    list(options?: {
        archived?: boolean;
        deleted?: boolean;
    }, signal?: AbortSignal): Promise<CliResult<unknown>>;
    get(id: number, signal?: AbortSignal): Promise<CliResult<unknown>>;
    create(fields: Record<string, unknown>, signal?: AbortSignal): Promise<CliResult<unknown>>;
    update(id: number, fields: Record<string, unknown>, signal?: AbortSignal): Promise<CliResult<unknown>>;
    delete(id: number, signal?: AbortSignal): Promise<CliResult<unknown>>;
    restore(id: number, signal?: AbortSignal): Promise<CliResult<unknown>>;
}
/** 项目操作通过注入的宿主客户端执行，身份与权限由宿主校验。 */
export declare function createProjectCommands(client: CliClient): ProjectCommands;
