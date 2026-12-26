import { decodeMindFileReference } from '@/composables/mind/fileReference'
import { usePathFileAccess } from '@/services/pathFileAccess'

export const libraryLinkPattern = /^gugu:\/\/resolve-library-link\/([^/?#]{1,50000})$/u

function toLibraryLinkTarget(path: string): string {
  if (/^\/(?:personal|project|workspace)\//u.test(path) || /^file:\/\/\/(?!\/)/i.test(path)) return path
  if (/^\/(?!\/)/u.test(path)) {
    return 'file://' + path.split('/').map(segment => encodeURIComponent(segment)).join('/')
  }
  if (/^[A-Za-z]:[\\/]/u.test(path)) {
    const normalized = path.replaceAll('\\', '/')
    return 'file:///' + normalized.split('/').map((segment, index) => index === 0 ? segment : encodeURIComponent(segment)).join('/')
  }
  return path
}

export function useChatFileTargets() {
  const files = usePathFileAccess()
  const resolveLibraryLink = files.resolveLibraryLink
  return {
    canResolveLibraryLink: Boolean(resolveLibraryLink),
    async resolveLibraryTarget(href: string) {
      const match = libraryLinkPattern.exec(href)
      return match ? await resolveLibraryLink?.(decodeURIComponent(match[1]!)) : undefined
    },
    async resolveAttachmentTarget(path: string) {
      if (resolveLibraryLink) return resolveLibraryLink(toLibraryLinkTarget(path))
      const relativePath = /^\/personal\/(.+)$/u.exec(path)?.[1]
      if (!relativePath) return
      const reference = await files.reference({ directoryId: 'personal', relativePath })
      return { id: reference.id, kind: reference.type }
    },
    decodeFile: decodeMindFileReference,
  }
}
