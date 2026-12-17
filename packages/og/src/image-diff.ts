import sharp from 'sharp'

export interface OgImageDetails {
  bytes: number
  format?: string
  height?: number
  width?: number
}

export interface PixelDifference {
  different: number
  ratio: number
  total: number
}

export const details = async (contents: Buffer): Promise<OgImageDetails> => {
  const metadata = await sharp(contents).metadata()

  return {
    bytes: contents.byteLength,
    format: metadata.format,
    ...(metadata.height ? { height: metadata.height } : {}),
    ...(metadata.width ? { width: metadata.width } : {})
  }
}

/** Why an image cannot be decoded, or undefined when it can. */
export const decodeProblem = async (contents: Buffer): Promise<string | undefined> => {
  try {
    await sharp(contents).raw().toBuffer()

    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export const comparePixels = async (
  expected: Buffer,
  actual: Buffer,
  expectedDetails: OgImageDetails,
  actualDetails: OgImageDetails
): Promise<PixelDifference | undefined> => {
  if (
    expectedDetails.height !== actualDetails.height ||
    expectedDetails.width !== actualDetails.width
  ) return undefined

  const [expectedPixels, actualPixels] = await Promise.all([
    sharp(expected).ensureAlpha().raw().toBuffer(),
    sharp(actual).ensureAlpha().raw().toBuffer()
  ])

  const total = (actualDetails.height ?? 0) * (actualDetails.width ?? 0)
  let different = 0

  for (let offset = 0; offset < actualPixels.length; offset += 4) {
    if (!actualPixels.subarray(offset, offset + 4).equals(expectedPixels.subarray(offset, offset + 4))) {
      different += 1
    }
  }

  return { different, ratio: total === 0 ? 0 : different / total, total }
}
