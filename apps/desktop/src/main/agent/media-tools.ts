import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

export function desktopMediaTools(directory?: string) {
  if (!directory || !isAbsolute(directory)) return {}
  const ext = process.platform === 'win32' ? '.exe' : ''
  return {
    ffmpegPath: join(directory, `ffmpeg${ext}`),
    ffprobePath: join(directory, `ffprobe${ext}`),
  }
}

export function desktopMediaToolsDirectory(resources: string, packaged: boolean) {
  if (process.platform !== 'darwin' && (process.platform !== 'win32' || process.arch !== 'x64')) return undefined
  const directory = packaged ? join(resources, 'media-tools') : join(resources, 'media-tools', process.platform, process.arch)
  if (!packaged && !Object.values(desktopMediaTools(directory)).every(existsSync)) return undefined
  return directory
}
