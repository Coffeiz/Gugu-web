import type { Translator } from './locale.js';
export declare const objects: Record<string, {
    label: Parameters<Translator>[0];
    actions: Record<string, Parameters<Translator>[0]>;
}>;
export declare function needsFields(object: string, action: string): boolean;
export declare function renderHelp(t: Translator, object?: string, action?: string): string;
