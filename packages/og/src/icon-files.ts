export interface IcoImage {
  png: Uint8Array
  /** Width and height in pixels, up to 256. */
  size: number
}

const headerBytes = 6
const entryBytes = 16

/** Pack square PNG images into one ICO file. */
export const packIco = (images: readonly IcoImage[]): Uint8Array => {
  let offset = headerBytes + images.length * entryBytes
  const bytes = new Uint8Array(images.reduce((total, { png }) => total + png.length, offset))
  const view = new DataView(bytes.buffer)

  view.setUint16(2, 1, true)

  view.setUint16(4, images.length, true)

  images.forEach(({ png, size }, index) => {
    const entry = headerBytes + index * entryBytes

    // One byte stores each dimension, so 256 wraps to the reserved value zero.
    view.setUint8(entry, size % 256)

    view.setUint8(entry + 1, size % 256)

    view.setUint16(entry + 4, 1, true)

    view.setUint16(entry + 6, 32, true)

    view.setUint32(entry + 8, png.length, true)

    view.setUint32(entry + 12, offset, true)

    bytes.set(png, offset)

    offset += png.length
  })

  return bytes
}

/** Read the sizes listed in an ICO file. Other formats return undefined and damaged ICO files throw. */
export const readIcoSizes = (bytes: Uint8Array): string[] | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (bytes.length < headerBytes || view.getUint32(0, true) !== 0x00010000) return undefined

  const count = view.getUint16(4, true)

  if (count === 0 || bytes.length < headerBytes + count * entryBytes)
    throw new Error('The ICO directory is incomplete.')

  return Array.from({ length: count }, (_, index) => {
    const entry = headerBytes + index * entryBytes

    if (view.getUint32(entry + 12, true) + view.getUint32(entry + 8, true) > bytes.length) {
      throw new Error('The ICO image data is incomplete.')
    }

    return `${view.getUint8(entry) || 256}x${view.getUint8(entry + 1) || 256}`
  })
}

/** Describe declared pixel sizes that an icon file does not contain. */
export const iconSizeProblem = (declared: string | undefined, actual: readonly string[]): string | undefined => {
  const sizes =
    declared
      ?.toLowerCase()
      .split(/\s+/u)
      .filter(size => /^\d+x\d+$/u.test(size)) ?? []

  return sizes.some(size => !actual.includes(size))
    ? `declares ${sizes.join(', ')}, but the file contains ${actual.join(', ')}`
    : undefined
}
