const uint24LittleEndian = (bytes: Uint8Array, offset: number): number =>
  (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16)

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10] as const

/**
 * Whether the bytes at `offset` spell `text` in ASCII. Signatures are compared byte by byte, because
 * decoding a header as UTF-8 can join the bytes around them, such as the size of a RIFF file, into
 * one character and move the signature.
 */
const hasAscii = (bytes: Uint8Array, offset: number, text: string): boolean => {
  const expected = new TextEncoder().encode(text)

  return bytes.length >= offset + expected.length && expected.every((value, index) => bytes[offset + index] === value)
}

/** Read the pixel size from the header of a PNG, GIF, WebP or JPEG file without decoding it. */
export const imageDimensions = (
  bytes: Uint8Array,
  contentType: string
): { height: number; width: number } | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (bytes.length >= 24 && bytes.slice(0, 8).every((value, index) => value === pngSignature[index])) {
    return { height: view.getUint32(20), width: view.getUint32(16) }
  }

  if (bytes.length >= 10 && (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a'))) {
    return { height: view.getUint16(8, true), width: view.getUint16(6, true) }
  }

  if (bytes.length >= 30 && hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) {
    if (hasAscii(bytes, 12, 'VP8X')) {
      return { height: uint24LittleEndian(bytes, 27) + 1, width: uint24LittleEndian(bytes, 24) + 1 }
    }

    if (hasAscii(bytes, 12, 'VP8 ') && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { height: view.getUint16(28, true) & 0x3fff, width: view.getUint16(26, true) & 0x3fff }
    }

    if (hasAscii(bytes, 12, 'VP8L') && bytes[20] === 0x2f) {
      const first = bytes[21] ?? 0
      const second = bytes[22] ?? 0
      const third = bytes[23] ?? 0
      const fourth = bytes[24] ?? 0

      return {
        height: 1 + ((second >> 6) | (third << 2) | ((fourth & 0x0f) << 10)),
        width: 1 + first + ((second & 0x3f) << 8)
      }
    }
  }

  if ((contentType.includes('jpeg') || (bytes[0] === 0xff && bytes[1] === 0xd8)) && bytes.length >= 4) {
    let offset = 2

    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) break

      const marker = bytes[offset + 1] ?? 0
      const length = view.getUint16(offset + 2)

      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) }
      }

      if (length < 2) break

      offset += length + 2
    }
  }

  if (contentType.includes('svg')) {
    const source = new TextDecoder().decode(bytes.slice(0, Math.min(bytes.length, 65_536)))
    const tag = /<svg\b([^>]*)>/iu.exec(source)?.[1] ?? ''
    const values: Record<string, string> = {}

    for (const match of tag.matchAll(/(?:^|\s)(width|height|viewBox)\s*=\s*(?:"([^"]*)"|'([^']*)')/giu)) {
      if (match[1]) values[match[1].toLowerCase()] = match[2] ?? match[3] ?? ''
    }

    const width = Number.parseFloat(values.width ?? '')
    const height = Number.parseFloat(values.height ?? '')

    if (Number.isFinite(width) && Number.isFinite(height)) return { height, width }

    const viewBox = values.viewbox
      ?.trim()
      .split(/[\s,]+/u)
      .map(Number)

    if (viewBox?.length === 4 && viewBox.every(Number.isFinite)) {
      return { height: viewBox[3] ?? 0, width: viewBox[2] ?? 0 }
    }
  }

  return undefined
}
