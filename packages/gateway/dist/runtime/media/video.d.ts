import type { VendorMediaSource } from '@gugu/core/providers';
export interface ImVideoProbe {
    width: number;
    height: number;
    bitRate: number;
    duration: number | null;
    codec: string | null;
    fps: number | null;
}
export interface ImProcessedVideo {
    bytes: Uint8Array;
    mime: 'video/mp4';
    probe: ImVideoProbe;
}
export declare class ImVideoCleanupError extends Error {
    constructor();
}
export declare function parseImVideoProbe(raw: Uint8Array): ImVideoProbe | null;
/** 不承担Provider选择/阈值/上传；只接受可信字节或受控stream，不接受任意本机路径/URL。 */
export declare function createImVideoProcessor(options?: {
    ffmpegPath?: string;
    ffprobePath?: string;
    temporaryRoot?: string;
    maxInputBytes?: number;
    maxOutputBytes?: number;
    probeTimeoutMs?: number;
    transcodeTimeoutMs?: number;
    maxConcurrent?: number;
}): {
    probe: (source: VendorMediaSource, signal: AbortSignal) => Promise<ImVideoProbe | null>;
    probeVideo(source: VendorMediaSource, signal: AbortSignal): Promise<{
        duration: number | null;
    }>;
    transcode(source: VendorMediaSource, profile: {
        maxDimension: number;
        bitrate: string;
    }, signal: AbortSignal): Promise<ImProcessedVideo | null>;
};
/** 宿主提供 Provider 传输，探测和转码复用同一个受限处理器。 */
export declare function videoProcessorPorts(processor?: {
    probe: (source: VendorMediaSource, signal: AbortSignal) => Promise<ImVideoProbe | null>;
    probeVideo(source: VendorMediaSource, signal: AbortSignal): Promise<{
        duration: number | null;
    }>;
    transcode(source: VendorMediaSource, profile: {
        maxDimension: number;
        bitrate: string;
    }, signal: AbortSignal): Promise<ImProcessedVideo | null>;
}): Pick<import('@gugu/core/providers').VendorMediaDependencies, 'probeVideo' | 'transcodeVideo'>;
