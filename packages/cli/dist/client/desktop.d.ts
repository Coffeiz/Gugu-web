import type { CliResult } from './client.js';
import type { Translator } from '../locale.js';
export declare function createDesktopClient(port: string, token: string, t: Translator): (path: string, method?: string, fields?: Record<string, unknown>) => Promise<CliResult<unknown>>;
