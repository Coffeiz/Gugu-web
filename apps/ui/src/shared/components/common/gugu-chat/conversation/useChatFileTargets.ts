import { decodeMindFileReference } from '@/composables/mind/fileReference'
import { usePathFileAccess } from '@/services/pathFileAccess'

export const libraryLinkPattern = /^gugu:\/\/resolve-library-link\/([^/?#]{1,50000})$/u

export function useChatFileTargets() {
  const resolveLibraryLink = usePathFileAccess().resolveLibraryLink
  return {
    canResolveLibraryLink: Boolean(resolveLibraryLink),
    async resolveLibraryTarget(href: string) {
      const match = libraryLinkPattern.exec(href)
      return match ? await resolveLibraryLink?.(decodeURIComponent(match[1]!)) : undefined
    },
    async resolveAttachmentTarget(path: string) {
      return resolveLibraryLink?.(path)
    },
    decodeFile: decodeMindFileReference,
  }
}
