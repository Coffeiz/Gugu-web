import { expect, it } from 'vitest'
import { planFileThumbnail } from '../../../src/files/read.js'

it('File thumbnail keeps full images and SVG unchanged, including MIME normalization', () => {
  expect(planFileThumbnail('image/jpg', 'PNG', 'full')).toEqual({
    kind: 'raw',
    mimeType: 'image/jpeg',
  })
  expect(planFileThumbnail('image/svg+xml', null, 'card')).toEqual({
    kind: 'raw',
    mimeType: 'image/svg+xml',
  })
})

it('File thumbnail accepts generic MIME only when image content identifies a supported format', () => {
  expect(planFileThumbnail('application/octet-stream', 'png', 'tiny')).toEqual({
    kind: 'resize',
    mimeType: 'image/png',
    maxDimension: 20,
    quality: 75,
  })
  expect(planFileThumbnail('application/octet-stream', null, 'tiny')).toBeNull()
  expect(planFileThumbnail('text/plain', 'PNG', 'tiny')).toBeNull()
})

it('File thumbnail card profile bounds the longest edge to 768 pixels', () => {
  expect(planFileThumbnail('image/webp', null, 'card')).toEqual({
    kind: 'resize',
    mimeType: 'image/webp',
    maxDimension: 768,
    quality: 92,
  })
})
