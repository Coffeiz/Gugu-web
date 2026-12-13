import { expect, it } from 'vitest'
import { planAttachmentThumbnail } from '../../../src/files/read.js'

it('attachment thumbnail hides non-images and serves SVG without rasterizing it', () => {
  expect(planAttachmentThumbnail({ kind: 'file', ext: 'png', mimeType: 'image/png', qqFace: false, size: 'card' })).toBeNull()
  expect(planAttachmentThumbnail({ kind: 'image', ext: 'svg', mimeType: 'image/svg+xml', qqFace: false, size: 'card' })).toEqual({
    kind: 'raw', mimeType: 'image/svg+xml',
  })
})

it('attachment full size preserves GIF/WebP animation and QQ face originals', () => {
  for (const input of [
    { kind: 'image', ext: 'gif', mimeType: 'image/gif', qqFace: false, size: 'full' },
    { kind: 'image', ext: 'png', mimeType: 'image/png', qqFace: true, size: 'full' },
    { kind: 'image', ext: 'webp', mimeType: 'image/webp', qqFace: false, size: 'full' },
  ]) expect(planAttachmentThumbnail(input)).toEqual({ kind: 'raw', mimeType: input.mimeType })
})

it('attachment thumbnail uses bounded JPEG profiles and Python unknown-size default', () => {
  expect(planAttachmentThumbnail({ kind: 'image', ext: 'png', mimeType: 'image/png', qqFace: false, size: 'tiny' })).toEqual({
    kind: 'resize', mimeType: 'image/jpeg', maxDimension: 20, quality: 80,
  })
  expect(planAttachmentThumbnail({ kind: 'image', ext: 'png', mimeType: 'image/png', qqFace: false, size: 'card' })).toEqual({
    kind: 'resize', mimeType: 'image/jpeg', maxDimension: 768, quality: 80,
  })
  expect(planAttachmentThumbnail({ kind: 'image', ext: 'png', mimeType: 'image/png', qqFace: false, size: 'invalid' })).toEqual({
    kind: 'resize', mimeType: 'image/jpeg', maxDimension: 192, quality: 82,
  })
})
