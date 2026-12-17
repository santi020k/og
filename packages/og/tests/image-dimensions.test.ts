import { describe, expect, test } from 'vitest'

import { imageDimensions } from '../src/image-dimensions.js'

const ascii = (text: string): number[] => [...new TextEncoder().encode(text)]

/** A WebP file header: the RIFF size, then one chunk, padded to the 30 bytes the reader needs. */
const webp = (size: readonly number[], chunk: string, body: readonly number[]): Uint8Array => {
  const bytes = [...ascii('RIFF'), ...size, ...ascii('WEBP'), ...ascii(chunk), 0, 0, 0, 0, ...body]

  return Uint8Array.from([...bytes, ...Array.from({ length: Math.max(0, 30 - bytes.length) }, () => 0)])
}

// 1200 × 630 in each WebP format.
const lossy = [0, 0, 0, 0x9d, 0x01, 0x2a, 0xb0, 0x04, 0x76, 0x02]
const extended = [0, 0, 0, 0, 0xaf, 0x04, 0x00, 0x75, 0x02, 0x00]
const lossless = [0x2f, 0xaf, 0x44, 0x9d, 0x00]
// A RIFF size whose bytes are also valid UTF-8 text: dc bb decodes to one character. This is the
// size of a real 48 KB social image.
const utf8Size = [0xdc, 0xbb, 0x00, 0x00]
const asciiSize = [0x24, 0x00, 0x00, 0x00]

describe('imageDimensions', () => {
  test.each([
    ['a lossy', 'VP8 ', lossy],
    ['an extended', 'VP8X', extended],
    ['a lossless', 'VP8L', lossless]
  ] as const)('reads %s WebP whatever bytes its RIFF size has', (_name, chunk, body) => {
    for (const size of [asciiSize, utf8Size]) {
      expect(imageDimensions(webp(size, chunk, body), 'image/webp')).toEqual({ height: 630, width: 1200 })
    }
  })

  test('does not read a RIFF file that is not a WebP image', () => {
    const wave = webp(utf8Size, 'VP8 ', lossy)

    wave.set(ascii('WAVE'), 8)

    expect(imageDimensions(wave, 'image/webp')).toBeUndefined()
  })

  test('reads a GIF header', () => {
    const gif = Uint8Array.from([...ascii('GIF89a'), 0xb0, 0x04, 0x76, 0x02])

    expect(imageDimensions(gif, 'image/gif')).toEqual({ height: 630, width: 1200 })
  })
})
