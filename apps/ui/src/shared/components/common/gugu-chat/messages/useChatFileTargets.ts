import { decodeMindFileReference } from '@/composables/mind/fileReference'
import { usePathFileAccess } from '@/services/pathFileAccess'

export const libraryLinkPattern = /^gugu:\/\/resolve-library-link\/([^/?#]{1,50000})$/u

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
      if (resolveLibraryLink) return resolveLibraryLink(path)
      const relativePath = /^\/personal\/(.+)$/u.exec(path)?.[1]
      if (!relativePath) return
      const reference = await files.reference({ directoryId: 'personal', relativePath })
      return { id: reference.id, kind: reference.type }
    },
    decodeFile: decodeMindFileReference,
  }
}
