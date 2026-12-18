import type { DesktopFileDirectory, DesktopReply } from '@gugu/core/desktop'

export interface DesktopPreviewMetadata {
  galleryIndex?: number
  gallerySize?: number
  displayName: string
  ext: string
  mimeType?: string | null
  sizeBytes?: number
}

export interface DesktopPreviewFile extends DesktopPreviewMetadata {
  workspaceFile: { directoryId: DesktopFileDirectory; relativePath: string; identity?: string }
}

export type ChatImageTarget = { attachmentId: string } | { libraryPath: string }
export type DesktopPreviewRequest = { gallery: ChatImageTarget[]; index: number } | DesktopPreviewFile | { attachmentId: string } | { libraryPath: string } | { relativeHref: string }
export type DesktopPreviewWindowFile = DesktopPreviewFile | (DesktopPreviewMetadata & { contentUrl: string; canReveal?: false })

export const previewWindowChannels = {
  open: 'gugu:preview-window:open',
  read: 'gugu:preview-window:read',
  resolveImages: 'gugu:preview-window:resolve-images',
  siblings: 'gugu:preview-window:siblings',
  close: 'gugu:preview-window:close',
  reveal: 'gugu:preview-window:reveal',
  state: 'gugu:preview-window:state',
  stateChanged: 'gugu:preview-window:state-changed',
} as const

export interface DesktopPreviewWindowState { fullscreen: boolean; pinned: boolean }
export type DesktopPreviewWindowControl = 'read' | 'fullscreen' | 'pin'

export interface PreviewWindowBridge {
  open(file: DesktopPreviewRequest): Promise<DesktopReply<null>>
  resolveImages(paths: string[]): Promise<DesktopReply<Array<{ path: string; relativePath: string; name: string }>>>
  read(relativePath?: string | number): Promise<DesktopReply<DesktopPreviewWindowFile>>
  siblings(): Promise<DesktopReply<DesktopPreviewFile[]>>
  close(): Promise<DesktopReply<null>>
  reveal(): Promise<DesktopReply<null>>
  state(action: DesktopPreviewWindowControl, enabled?: boolean): Promise<DesktopReply<DesktopPreviewWindowState>>
  onStateChanged(callback: (state: DesktopPreviewWindowState) => void): () => void
}
